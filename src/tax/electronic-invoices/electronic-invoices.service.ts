import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ElectronicInvoicesFilterInput } from './dto/electronic-invoices-filter.input';
import { UpdateElectronicInvoiceInput } from './dto/update-electronic-invoice.input';
import {
  ElectronicInvoiceFile,
  ElectronicInvoiceFileKind,
} from './entities/electronic-invoice-file.entity';
import {
  ElectronicInvoice,
  PaymentSource,
  TaxClassification,
} from './entities/electronic-invoice.entity';

const MAX_PAGE = 200;

// Read side and manual overrides of the electronic invoices.
@Injectable()
export class ElectronicInvoicesService {
  constructor(
    @InjectRepository(ElectronicInvoice)
    private readonly invoicesRepository: Repository<ElectronicInvoice>,
    @InjectRepository(ElectronicInvoiceFile)
    private readonly filesRepository: Repository<ElectronicInvoiceFile>,
  ) {}

  findAll(
    userId: string,
    filter: ElectronicInvoicesFilterInput = {},
  ): Promise<ElectronicInvoice[]> {
    const query = this.invoicesRepository
      .createQueryBuilder('invoice')
      .where('invoice.user_id = :userId', { userId });

    if (filter.month != null && filter.fiscalYear == null) {
      throw new BadRequestException('month requires fiscalYear');
    }
    if (filter.fiscalYear != null) {
      const [from, to] = issueDateRange(filter.fiscalYear, filter.month);
      query.andWhere(
        'invoice.issue_date >= :from AND invoice.issue_date < :to',
        {
          from,
          to,
        },
      );
    }
    if (filter.issuerNit) {
      query.andWhere('invoice.issuer_nit = :issuerNit', {
        issuerNit: filter.issuerNit.trim(),
      });
    }
    if (filter.classification) {
      query.andWhere('invoice.tax_classification = :classification', {
        classification: filter.classification,
      });
    }
    // same rule as isEligibleFor1Percent, in SQL
    const eligible =
      'invoice.is_electronic_payment IS TRUE AND invoice.tax_classification = :personal';
    if (filter.eligibleFor1Percent === true) {
      query.andWhere(eligible, {
        personal: TaxClassification.PERSONAL_1_PERCENT,
      });
    } else if (filter.eligibleFor1Percent === false) {
      query.andWhere(`NOT (${eligible})`, {
        personal: TaxClassification.PERSONAL_1_PERCENT,
      });
    }

    return query
      .orderBy('invoice.issue_date', 'DESC')
      .addOrderBy('invoice.created_at', 'DESC')
      .take(Math.min(Math.max(filter.limit ?? 50, 1), MAX_PAGE))
      .skip(Math.max(filter.offset ?? 0, 0))
      .getMany();
  }

  async findOne(id: string, userId: string): Promise<ElectronicInvoice> {
    const invoice = await this.invoicesRepository.findOne({
      where: { id, userId },
    });
    if (!invoice) {
      throw new NotFoundException(`Electronic invoice ${id} not found`);
    }
    return invoice;
  }

  async update(
    userId: string,
    id: string,
    input: UpdateElectronicInvoiceInput,
  ): Promise<ElectronicInvoice> {
    const invoice = await this.findOne(id, userId);
    const changes: Partial<ElectronicInvoice> = {};
    // an explicit null ("unknown") is also a manual decision
    if (input.isElectronicPayment !== undefined) {
      changes.isElectronicPayment = input.isElectronicPayment;
      changes.paymentSource = PaymentSource.MANUAL;
    }
    if (input.taxClassification) {
      changes.taxClassification = input.taxClassification;
    }
    if (Object.keys(changes).length === 0) {
      return invoice;
    }
    await this.invoicesRepository.update({ id: invoice.id, userId }, changes);
    return this.findOne(id, userId);
  }

  // Kinds of support files per invoice, in one query for a whole page.
  async fileKinds(
    invoiceIds: string[],
  ): Promise<Map<string, ElectronicInvoiceFileKind[]>> {
    const kinds = new Map<string, ElectronicInvoiceFileKind[]>();
    if (invoiceIds.length === 0) {
      return kinds;
    }
    const rows = await this.filesRepository.find({
      where: { invoiceId: In(invoiceIds) },
      select: { invoiceId: true, kind: true },
    });
    for (const row of rows) {
      const list = kinds.get(row.invoiceId) ?? [];
      if (!list.includes(row.kind)) {
        list.push(row.kind);
      }
      kinds.set(row.invoiceId, list);
    }
    return kinds;
  }

  // First file of that kind; the invoice must belong to the user.
  async findFile(
    userId: string,
    invoiceId: string,
    kind: ElectronicInvoiceFileKind,
  ): Promise<ElectronicInvoiceFile> {
    await this.findOne(invoiceId, userId);
    const file = await this.filesRepository.findOne({
      where: { invoiceId, kind },
      order: { createdAt: 'ASC' },
    });
    if (!file) {
      throw new NotFoundException(
        `The invoice ${invoiceId} has no ${kind.toUpperCase()} file`,
      );
    }
    return file;
  }
}

// [from, to) as YYYY-MM-DD for a year or a month of it
export function issueDateRange(year: number, month?: number): [string, string] {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) {
    throw new BadRequestException('fiscalYear is not a valid year');
  }
  if (month == null) {
    return [`${year}-01-01`, `${year + 1}-01-01`];
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new BadRequestException('month must be between 1 and 12');
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  return [`${year}-${pad(month)}-01`, `${next[0]}-${pad(next[1])}-01`];
}
