import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  MailConnection,
  MailConnectionStatus,
} from '../../mail/entities/mail-connection.entity';
import {
  GmailApi,
  GmailClientService,
} from '../../mail/gmail/gmail-client.service';
import { MailConnectionsService } from '../../mail/mail-connections.service';
import {
  ExtractedPdf,
  ExtractedXml,
  extractInvoiceDocuments,
} from '../../mail/parsing/attachment-extractor';
import {
  ParsedInvoice,
  parseDianInvoice,
} from '../../mail/parsing/ubl-invoice.parser';
import { TaxThresholdAlertsService } from '../tax-dashboard/tax-threshold-alerts.service';
import {
  fiscalFloor,
  TaxYearConfigService,
} from '../tax-year-config/tax-year-config.service';
import {
  ElectronicInvoiceSyncResult,
  ElectronicInvoiceSyncState,
} from './dto/electronic-invoice-sync.result';
import {
  ElectronicInvoiceStoreService,
  RecordOutcome,
} from './electronic-invoice-store.service';
import {
  TaxMailScanMessage,
  TaxMailScanStatus,
} from './entities/tax-mail-scan-message.entity';

const DAY_MS = 24 * 60 * 60 * 1000;
// the daily cron only looks back this far; older mail is read by the mutation
const CRON_LOOKBACK_DAYS = 7;
// a message stuck in PROCESSING longer than this (process crash) is reclaimed
const STALE_PROCESSING_MINUTES = 60;

export type ScanSummary = Partial<Record<TaxMailScanStatus, number>>;

/**
 * Gmail query of the fiscal scan. One day earlier than `since` because Gmail
 * evaluates `after:` in its own time zone; the issue date floor filters the
 * extra day anyway.
 */
export function buildFiscalQuery(since: string): string {
  const from = new Date(new Date(`${since}T00:00:00Z`).getTime() - DAY_MS)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '/');
  return `has:attachment (filename:xml OR filename:zip OR filename:rar) after:${from}`;
}

interface ParsedDocument {
  xml: ExtractedXml;
  invoice: ParsedInvoice;
}

// Fiscal scan of the mailbox: reads the electronic invoices of EVERY sender
// (not only the configured ones) and stores them in electronic_invoices. It
// never creates expenses. Idempotent at two levels: tax_mail_scan_messages
// (one processing per Gmail message) and electronic_invoices (user_id, cufe).
@Injectable()
export class ElectronicInvoiceScanService {
  private readonly logger = new Logger(ElectronicInvoiceScanService.name);
  // users with a scan in progress in this process
  private readonly running = new Set<string>();

  constructor(
    @InjectRepository(TaxMailScanMessage)
    private readonly scanRepository: Repository<TaxMailScanMessage>,
    private readonly gmailClient: GmailClientService,
    private readonly connectionsService: MailConnectionsService,
    private readonly store: ElectronicInvoiceStoreService,
    private readonly taxYears: TaxYearConfigService,
    @Optional()
    private readonly thresholdAlerts?: TaxThresholdAlertsService,
  ) {}

  // Starts the scan of a fiscal year and returns without waiting: a full year
  // of mail can take minutes. Progress shows up in electronicInvoices.
  async start(
    userId: string,
    fiscalYear: number,
  ): Promise<ElectronicInvoiceSyncResult> {
    const config = await this.taxYears.findOne(fiscalYear);
    if (!config) {
      throw new BadRequestException(
        `Fiscal year ${fiscalYear} is not configured`,
      );
    }
    if (this.running.has(userId)) {
      return { fiscalYear, state: ElectronicInvoiceSyncState.ALREADY_RUNNING };
    }
    void this.scanUser(userId, fiscalFloor(fiscalYear))
      .catch((error) =>
        this.logger.error(
          `Fiscal invoice scan of user ${userId} failed: ${(error as Error).message}`,
        ),
      )
      // once the sync completes (even partially); evaluate() never throws
      .then(() => this.thresholdAlerts?.evaluate(userId, fiscalYear));
    return { fiscalYear, state: ElectronicInvoiceSyncState.STARTED };
  }

  async scanUser(userId: string, since: string): Promise<ScanSummary> {
    const summary: ScanSummary = {};
    if (this.running.has(userId)) {
      return summary;
    }
    this.running.add(userId);
    try {
      const connections = (
        await this.connectionsService.findAll(userId)
      ).filter(isScannable);
      for (const connection of connections) {
        await this.scanConnectionSafely(connection, since, summary);
      }
      return summary;
    } finally {
      this.running.delete(userId);
    }
  }

  // Daily safety net (cron): recent mail of every active mailbox.
  async scanAll(now: Date = new Date()): Promise<ScanSummary> {
    const summary: ScanSummary = {};
    const earliest = await this.taxYears.earliestFiscalYear();
    if (earliest === null) {
      return summary;
    }
    const floor = fiscalFloor(earliest);
    const recent = new Date(now.getTime() - CRON_LOOKBACK_DAYS * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const since = recent > floor ? recent : floor;

    for (const connection of await this.connectionsService.findActive()) {
      if (!isScannable(connection) || this.running.has(connection.userId)) {
        continue;
      }
      this.running.add(connection.userId);
      try {
        await this.scanConnectionSafely(connection, since, summary);
      } finally {
        this.running.delete(connection.userId);
      }
    }
    return summary;
  }

  // a failing mailbox (revoked token, Gmail down) must not stop the others
  private async scanConnectionSafely(
    connection: MailConnection,
    since: string,
    summary: ScanSummary,
  ): Promise<void> {
    try {
      const api = this.connectionsService.gmailFor(connection);
      const ids = await this.gmailClient.searchMessages(
        api,
        buildFiscalQuery(since),
      );
      for (const messageId of ids) {
        const status = await this.scanMessage(connection, api, messageId);
        if (status) {
          summary[status] = (summary[status] ?? 0) + 1;
        }
      }
    } catch (error) {
      this.logger.warn(
        `Fiscal scan of mailbox ${connection.id} failed: ${(error as Error).message}`,
      );
    }
  }

  // Returns the final status, or null when another pass already owns it.
  private async scanMessage(
    connection: MailConnection,
    api: GmailApi,
    messageId: string,
  ): Promise<TaxMailScanStatus | null> {
    const lockId = await this.claim(connection, messageId);
    if (!lockId) {
      return null;
    }
    try {
      const attachments = await this.gmailClient.getInvoiceAttachments(
        api,
        messageId,
      );
      const { xmls, pdfs } = await extractInvoiceDocuments(attachments);
      const documents = uniqueByCufe(
        xmls
          .map((xml) => ({ xml, invoice: parseDianInvoice(xml.content) }))
          .filter((doc): doc is ParsedDocument => doc.invoice !== null),
      );
      if (documents.length === 0) {
        return this.finish(lockId, TaxMailScanStatus.NO_INVOICE);
      }

      const outcomes: RecordOutcome[] = [];
      for (const document of documents) {
        const { outcome } = await this.store.record({
          userId: connection.userId,
          invoice: document.invoice,
          xml: { filename: document.xml.filename, data: document.xml.data },
          pdfs: pdfsFor(document, documents.length, pdfs),
          sourceEmailId: messageId,
          mailConnectionId: connection.id,
        });
        outcomes.push(outcome);
      }
      const created = outcomes.filter(
        (outcome) => outcome === RecordOutcome.CREATED,
      ).length;
      const status =
        created > 0
          ? TaxMailScanStatus.RECORDED
          : outcomes.includes(RecordOutcome.EXISTING)
            ? TaxMailScanStatus.DUPLICATE
            : TaxMailScanStatus.OUT_OF_RANGE;
      return this.finish(lockId, status, null, created);
    } catch (error) {
      const reason = (error as Error).message;
      this.logger.warn(`Fiscal scan of message ${messageId} failed: ${reason}`);
      return this.finish(lockId, TaxMailScanStatus.FAILED, reason);
    }
  }

  // Inserts the lock row; a FAILED or stale PROCESSING row is reclaimed so a
  // transient error is retried on the next pass.
  private async claim(
    connection: MailConnection,
    messageId: string,
  ): Promise<string | null> {
    const inserted = await this.scanRepository
      .createQueryBuilder()
      .insert()
      .into(TaxMailScanMessage)
      .values({
        userId: connection.userId,
        connectionId: connection.id,
        gmailMessageId: messageId,
        status: TaxMailScanStatus.PROCESSING,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    const id = (inserted.raw as { id: string }[])[0]?.id;
    if (id) {
      return id;
    }

    const reclaimed = await this.scanRepository
      .createQueryBuilder()
      .update(TaxMailScanMessage)
      .set({ status: TaxMailScanStatus.PROCESSING, error: null })
      .where(
        `connection_id = :connectionId AND gmail_message_id = :messageId AND (status = :failed OR (status = :processing AND updated_at < now() - make_interval(mins => :staleMinutes)))`,
        {
          connectionId: connection.id,
          messageId,
          failed: TaxMailScanStatus.FAILED,
          processing: TaxMailScanStatus.PROCESSING,
          staleMinutes: STALE_PROCESSING_MINUTES,
        },
      )
      .returning(['id'])
      .execute();
    return (reclaimed.raw as { id: string }[])[0]?.id ?? null;
  }

  private async finish(
    lockId: string,
    status: TaxMailScanStatus,
    error: string | null = null,
    invoicesRecorded = 0,
  ): Promise<TaxMailScanStatus> {
    await this.scanRepository.update(
      { id: lockId },
      { status, error, invoicesRecorded },
    );
    return status;
  }
}

function isScannable(connection: MailConnection): boolean {
  return (
    connection.status === MailConnectionStatus.ACTIVE &&
    connection.tokenCiphertext !== null
  );
}

// A DIAN zip often brings the AttachedDocument and the bare Invoice: same CUFE.
function uniqueByCufe(documents: ParsedDocument[]): ParsedDocument[] {
  const seen = new Set<string>();
  return documents.filter((document) => {
    if (seen.has(document.invoice.cufe)) {
      return false;
    }
    seen.add(document.invoice.cufe);
    return true;
  });
}

// With one invoice in the message every PDF belongs to it; with several, only
// the PDF named like the XML (the DIAN zip convention) is attached.
function pdfsFor(
  document: ParsedDocument,
  invoiceCount: number,
  pdfs: ExtractedPdf[],
): ExtractedPdf[] {
  if (invoiceCount === 1) {
    return pdfs;
  }
  const stem = document.xml.filename.replace(/\.xml$/i, '').toLowerCase();
  return pdfs.filter(
    (pdf) => pdf.filename.replace(/\.pdf$/i, '').toLowerCase() === stem,
  );
}
