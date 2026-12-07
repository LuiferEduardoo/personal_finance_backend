import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { CurrentUserRest } from '../../auth/decorators/current-user-rest.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { Principal } from '../../auth/principal';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { attachmentDisposition } from './file-names';
import { TaxExportService } from './tax-export.service';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Files for the accountant (REST: binary downloads).
@Controller('tax')
@UseGuards(JwtAuthGuard)
export class TaxExportController {
  constructor(private readonly exportService: TaxExportService) {}

  @Get(':year/export.xlsx')
  @Scopes(ApiScope.TAX_READ)
  async workbook(
    @CurrentUserRest() user: Principal,
    @Param('year', ParseIntPipe) year: number,
  ): Promise<StreamableFile> {
    const data = await this.exportService.workbook(user.sub, year);
    return new StreamableFile(data, {
      type: XLSX_MIME,
      length: data.byteLength,
      disposition: attachmentDisposition(`renta-${year}.xlsx`),
    });
  }

  @Get(':year/supports.zip')
  @Scopes(ApiScope.TAX_READ)
  async supports(
    @CurrentUserRest() user: Principal,
    @Param('year', ParseIntPipe) year: number,
  ): Promise<StreamableFile> {
    const data = await this.exportService.supportsZip(user.sub, year);
    return new StreamableFile(
      Buffer.from(data.buffer, data.byteOffset, data.byteLength),
      {
        type: 'application/zip',
        length: data.byteLength,
        disposition: attachmentDisposition(`soportes-renta-${year}.zip`),
      },
    );
  }
}
