import {
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { CurrentUserRest } from '../../auth/decorators/current-user-rest.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { Principal } from '../../auth/principal';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { ElectronicInvoicesService } from './electronic-invoices.service';
import { ElectronicInvoiceFileKind } from './entities/electronic-invoice-file.entity';

// Binary downloads go through REST, same decision as the investments import.
@Controller('tax/invoices')
@UseGuards(JwtAuthGuard)
export class ElectronicInvoicesController {
  constructor(private readonly invoicesService: ElectronicInvoicesService) {}

  @Get(':id/files/:kind')
  @Scopes(ApiScope.TAX_READ)
  async download(
    @CurrentUserRest() user: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind', new ParseEnumPipe(ElectronicInvoiceFileKind))
    kind: ElectronicInvoiceFileKind,
  ): Promise<StreamableFile> {
    const file = await this.invoicesService.findFile(user.sub, id, kind);
    return new StreamableFile(file.data, {
      type: file.mimeType,
      length: file.data.byteLength,
      disposition: `attachment; filename="${safeFilename(file.filename)}"`,
    });
  }
}

// the name comes from a mail attachment: keep it header-safe
function safeFilename(name: string): string {
  return name.replace(/[^\w.-]+/g, '_') || 'file';
}
