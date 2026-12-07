import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUserRest } from '../../auth/decorators/current-user-rest.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { Principal } from '../../auth/principal';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { attachmentDisposition } from '../export/file-names';
import { PatrimonyFileInfo, PatrimonyService } from './patrimony.service';

export const MAX_SUPPORT_BYTES = 10 * 1024 * 1024;
const PDF_MAGIC = Buffer.from('%PDF-');

// Both the declared type and the content must be a PDF: the MIME type alone
// is whatever the client says.
export function assertPdf(file?: Express.Multer.File): void {
  if (!file) {
    throw new BadRequestException('Missing file (field "file")');
  }
  if (file.size > MAX_SUPPORT_BYTES) {
    throw new BadRequestException('The file exceeds 10 MB');
  }
  const pdfMime = file.mimetype === 'application/pdf';
  const pdfContent =
    file.buffer?.length >= PDF_MAGIC.length &&
    file.buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);
  if (!pdfMime || !pdfContent) {
    throw new BadRequestException('Only PDF supports are accepted');
  }
}

// Binary supports of the patrimony items go through REST (multer).
@Controller('tax/patrimony')
@UseGuards(JwtAuthGuard)
export class PatrimonyController {
  constructor(private readonly patrimonyService: PatrimonyService) {}

  @Post('items/:id/files')
  @Scopes(ApiScope.TAX_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_SUPPORT_BYTES } }),
  )
  upload(
    @CurrentUserRest() user: Principal,
    @Param('id', ParseUUIDPipe) itemId: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<PatrimonyFileInfo> {
    assertPdf(file);
    return this.patrimonyService.addFile(user.sub, itemId, file!);
  }

  @Get('files/:fileId')
  @Scopes(ApiScope.TAX_READ)
  async download(
    @CurrentUserRest() user: Principal,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ): Promise<StreamableFile> {
    const file = await this.patrimonyService.findFile(user.sub, fileId);
    return new StreamableFile(file.data, {
      type: file.mimeType,
      length: file.data.byteLength,
      disposition: attachmentDisposition(file.filename),
    });
  }

  @Delete('files/:fileId')
  @Scopes(ApiScope.TAX_WRITE)
  remove(
    @CurrentUserRest() user: Principal,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ): Promise<boolean> {
    return this.patrimonyService.removeFile(user.sub, fileId);
  }
}
