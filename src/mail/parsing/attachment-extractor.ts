import { unzipSync } from 'fflate';
import { createExtractorFromData } from 'node-unrar-js';

// Saca los XML de los adjuntos de un correo. Las facturas electrónicas llegan
// como .xml suelto, como .zip (lo que pide la DIAN) o como .rar (lo que usan
// algunos comercios), normalmente con el PDF al lado. El XML es el
// documento legal y es el que se interpreta; the PDF is only returned by
// `extractInvoiceDocuments`, for the fiscal archive.

export interface MailAttachment {
  filename: string;
  mimeType: string;
  data: Buffer;
}

// Tope por archivo, comprimido o descomprimido. Una factura pesa unos KB; esto
// corta bombas de compresión y adjuntos que no tienen nada que ver.
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

// un comprimido dentro de otro (zip dentro de rar) sí; más niveles, no
const MAX_DEPTH = 2;

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const RAR_MAGIC = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07];

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF

type Kind = 'xml' | 'pdf' | 'zip' | 'rar' | 'other';

// An XML document with its raw bytes (kept for fiscal archiving) and its
// decoded text (what the parser reads).
export interface ExtractedXml {
  filename: string;
  data: Buffer;
  content: string;
}

export interface ExtractedPdf {
  filename: string;
  data: Buffer;
}

export interface ExtractedInvoiceDocuments {
  xmls: ExtractedXml[];
  pdfs: ExtractedPdf[];
}

/**
 * Devuelve el texto de cada XML encontrado, en el orden en que aparece. Un
 * comprimido corrupto o con contraseña se salta sin tumbar el resto.
 */
export async function extractXmlDocuments(
  attachments: MailAttachment[],
): Promise<string[]> {
  const { xmls } = await extractInvoiceDocuments(attachments);
  return xmls.map((xml) => xml.content);
}

/**
 * Same walk as `extractXmlDocuments`, but also returns the PDFs (loose or
 * inside a zip/rar) so the fiscal archive can keep the graphic representation
 * next to the legal XML.
 */
export async function extractInvoiceDocuments(
  attachments: MailAttachment[],
): Promise<ExtractedInvoiceDocuments> {
  const found: ExtractedInvoiceDocuments = { xmls: [], pdfs: [] };
  for (const attachment of attachments) {
    await collect(attachment.filename, attachment.data, 0, found);
  }
  return found;
}

async function collect(
  filename: string,
  data: Uint8Array,
  depth: number,
  found: ExtractedInvoiceDocuments,
): Promise<void> {
  if (data.byteLength > MAX_ATTACHMENT_BYTES) {
    return;
  }
  const kind = detect(filename, data);
  if (kind === 'xml') {
    found.xmls.push({
      filename: baseName(filename),
      data: Buffer.from(data),
      content: decodeXml(data),
    });
    return;
  }
  if (kind === 'pdf') {
    found.pdfs.push({ filename: baseName(filename), data: Buffer.from(data) });
    return;
  }
  if (depth >= MAX_DEPTH || kind === 'other') {
    return;
  }

  const entries =
    kind === 'zip' ? unzipEntries(data) : await unrarEntries(data);
  for (const entry of entries) {
    await collect(entry.name, entry.data, depth + 1, found);
  }
}

// entries inside an archive may carry folders ("factura/fv.xml")
function baseName(filename: string): string {
  return filename.split(/[\\/]/).pop() || filename;
}

// Se decide por la firma del archivo antes que por el nombre: hay remitentes
// que mandan un .zip llamado .rar y viceversa.
function detect(filename: string, data: Uint8Array): Kind {
  if (startsWith(data, ZIP_MAGIC)) {
    return 'zip';
  }
  if (startsWith(data, RAR_MAGIC)) {
    return 'rar';
  }
  if (startsWith(data, PDF_MAGIC)) {
    return 'pdf';
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xml')) {
    return 'xml';
  }
  return 'other';
}

// solo lo que puede contener la factura; the PDF is decompressed too so the
// fiscal archive can keep it
function wanted(name: string): boolean {
  return /\.(xml|zip|rar|pdf)$/i.test(name);
}

interface Entry {
  name: string;
  data: Uint8Array;
}

function unzipEntries(data: Uint8Array): Entry[] {
  try {
    const files = unzipSync(data, {
      filter: (file) =>
        wanted(file.name) && file.originalSize <= MAX_ATTACHMENT_BYTES,
    });
    return Object.entries(files).map(([name, content]) => ({
      name,
      data: content,
    }));
  } catch {
    return [];
  }
}

async function unrarEntries(data: Uint8Array): Promise<Entry[]> {
  try {
    const extractor = await createExtractorFromData({
      data: data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      ) as ArrayBuffer,
    });
    const extracted = extractor.extract({
      files: (header) =>
        !header.flags.directory &&
        !header.flags.encrypted &&
        wanted(header.name) &&
        header.unpSize <= MAX_ATTACHMENT_BYTES,
    });
    // OJO: el iterador hay que recorrerlo ENTERO o el objeto de C++ no se
    // libera (lo advierte la documentación de node-unrar-js)
    const entries: Entry[] = [];
    for (const file of extracted.files) {
      if (file.extraction) {
        entries.push({ name: file.fileHeader.name, data: file.extraction });
      }
    }
    return entries;
  } catch {
    return [];
  }
}

// Casi todas vienen en UTF-8, pero algunos proveedores declaran ISO-8859-1 y
// leerlas como UTF-8 destrozaría las tildes de las descripciones.
function decodeXml(data: Uint8Array): string {
  const head = Buffer.from(data.subarray(0, 200)).toString('latin1');
  const encoding = /encoding=["']([^"']+)["']/i.exec(head)?.[1]?.toLowerCase();
  if (encoding === 'iso-8859-1' || encoding === 'latin1') {
    return Buffer.from(data).toString('latin1');
  }
  return Buffer.from(data).toString('utf8');
}

function startsWith(data: Uint8Array, magic: number[]): boolean {
  return magic.every((byte, index) => data[index] === byte);
}
