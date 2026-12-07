import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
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
import { BankStatementsImportService } from './bank-statements-import.service';
import {
  BankStatementCommitResult,
  BankStatementDraft,
  BankTransactionDraft,
} from './dto/bank-statement-draft.dto';
import { BankProductType } from './entities/bank-statement.entity';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

// MIME types browsers and banks send for CSV, XLSX and PDF. The list alone is
// NOT enough (a CSV very often arrives as application/octet-stream), so the
// extension is a fallback.
const ALLOWED_MIME_TYPES = [
  'text/csv',
  'application/csv',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
  'application/pdf',
];
const ALLOWED_EXTENSIONS = /\.(csv|tsv|txt|xlsx|xls|pdf)$/i;

interface RemapBody {
  statementId: string;
  columnMapping: Record<string, string>;
}

interface CommitBody {
  statementId: string;
  rows?: BankTransactionDraft[];
}

// REST with multer, like the investments import: upload -> review -> commit.
@Controller('tax/bank-statements')
@UseGuards(JwtAuthGuard)
export class BankStatementsController {
  constructor(private readonly importService: BankStatementsImportService) {}

  // Step 1: upload and get the draft. Persists NO movement.
  @Post('analyze')
  @Scopes(ApiScope.TAX_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }),
  )
  analyze(
    @CurrentUserRest() user: Principal,
    @UploadedFile() file?: Express.Multer.File,
    @Query('accountId') accountId?: string,
    @Query('productType') productType?: string,
    @Query('institution') institution?: string,
  ): Promise<BankStatementDraft> {
    this.assertFile(file);
    if (!accountId) {
      throw new BadRequestException('Missing accountId');
    }
    const product = productType
      ? Object.values(BankProductType).find((value) => value === productType)
      : undefined;
    if (productType && !product) {
      throw new BadRequestException(
        `productType must be one of ${Object.values(BankProductType).join(', ')}`,
      );
    }
    // the user ALWAYS comes from the token, never from the body
    return this.importService.analyze(user.sub, file!, {
      accountId,
      productType: product,
      institution,
    });
  }

  // Step 1b: re-parse the archived file with a corrected mapping.
  @Post('remap')
  @Scopes(ApiScope.TAX_WRITE)
  remap(
    @CurrentUserRest() user: Principal,
    @Body() body: RemapBody,
  ): Promise<BankStatementDraft> {
    if (!body?.statementId || !body?.columnMapping) {
      throw new BadRequestException('Missing statementId or columnMapping');
    }
    return this.importService.remap(
      user.sub,
      body.statementId,
      body.columnMapping,
    );
  }

  // Step 2: commit. Idempotent: committing twice duplicates nothing.
  @Post('commit')
  @Scopes(ApiScope.TAX_WRITE)
  commit(
    @CurrentUserRest() user: Principal,
    @Body() body: CommitBody,
  ): Promise<BankStatementCommitResult> {
    if (!body?.statementId) {
      throw new BadRequestException('Missing statementId');
    }
    return this.importService.commit(user.sub, body.statementId, body.rows);
  }

  @Post('discard')
  @Scopes(ApiScope.TAX_WRITE)
  discard(
    @CurrentUserRest() user: Principal,
    @Body() body: { statementId: string },
  ): Promise<boolean> {
    if (!body?.statementId) {
      throw new BadRequestException('Missing statementId');
    }
    return this.importService.discard(user.sub, body.statementId);
  }

  @Get()
  @Scopes(ApiScope.TAX_READ)
  async list(@CurrentUserRest() user: Principal) {
    const statements = await this.importService.findStatements(user.sub);
    // fileData and the draft are never returned here
    return statements.map((statement) => ({
      id: statement.id,
      accountId: statement.accountId,
      institution: statement.institution,
      productType: statement.productType,
      periodStart: statement.periodStart,
      periodEnd: statement.periodEnd,
      source: statement.source,
      status: statement.status,
      fileName: statement.fileName,
      parserProfile: statement.parserProfile,
      columnMapping: statement.columnMapping,
      stats: statement.stats,
      createdAt: statement.createdAt,
    }));
  }

  @Get(':id')
  @Scopes(ApiScope.TAX_READ)
  draft(
    @CurrentUserRest() user: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BankTransactionDraft[]> {
    return this.importService.statementDraft(user.sub, id);
  }

  private assertFile(file?: Express.Multer.File): void {
    if (!file) {
      throw new BadRequestException('Missing file (field "file")');
    }
    const mimeOk = ALLOWED_MIME_TYPES.includes(file.mimetype);
    const extensionOk = ALLOWED_EXTENSIONS.test(file.originalname);
    if (!mimeOk && !extensionOk) {
      throw new BadRequestException(
        'Unsupported format: upload a CSV, TSV, XLSX or PDF',
      );
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new BadRequestException('The file exceeds 10 MB');
    }
  }
}
