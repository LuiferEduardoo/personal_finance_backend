import { UseGuards } from '@nestjs/common';
import {
  Args,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { JwtPayload } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { ElectronicInvoiceSyncResult } from './dto/electronic-invoice-sync.result';
import { ElectronicInvoicesFilterInput } from './dto/electronic-invoices-filter.input';
import { UpdateElectronicInvoiceInput } from './dto/update-electronic-invoice.input';
import { ElectronicInvoiceScanService } from './electronic-invoice-scan.service';
import { ElectronicInvoicesService } from './electronic-invoices.service';
import { ElectronicInvoiceFileKind } from './entities/electronic-invoice-file.entity';
import { ElectronicInvoice } from './entities/electronic-invoice.entity';

// file kinds preloaded for a whole page (avoids one query per invoice)
type WithFileKinds = ElectronicInvoice & {
  fileKinds?: ElectronicInvoiceFileKind[];
};

@Resolver(() => ElectronicInvoice)
@UseGuards(GqlAuthGuard)
export class ElectronicInvoicesResolver {
  constructor(
    private readonly invoicesService: ElectronicInvoicesService,
    private readonly scanService: ElectronicInvoiceScanService,
  ) {}

  @Query(() => [ElectronicInvoice], {
    description: 'DIAN electronic invoices kept for the income tax return',
  })
  @Scopes(ApiScope.TAX_READ)
  async electronicInvoices(
    @CurrentUser() user: JwtPayload,
    @Args('filter', { nullable: true }) filter?: ElectronicInvoicesFilterInput,
  ): Promise<ElectronicInvoice[]> {
    const invoices = await this.invoicesService.findAll(user.sub, filter);
    const kinds = await this.invoicesService.fileKinds(
      invoices.map((invoice) => invoice.id),
    );
    for (const invoice of invoices as WithFileKinds[]) {
      invoice.fileKinds = kinds.get(invoice.id) ?? [];
    }
    return invoices;
  }

  @Mutation(() => ElectronicInvoice, {
    description:
      'Manual override of the payment means and/or the tax classification',
  })
  @Scopes(ApiScope.TAX_WRITE)
  updateElectronicInvoice(
    @CurrentUser() user: JwtPayload,
    @Args('id', { type: () => ID }) id: string,
    @Args('input') input: UpdateElectronicInvoiceInput,
  ): Promise<ElectronicInvoice> {
    return this.invoicesService.update(user.sub, id, input);
  }

  @Mutation(() => ElectronicInvoiceSyncResult, {
    description:
      'Scans the connected Gmail mailboxes for electronic invoices of any sender since Jan 1 of the fiscal year. Runs in the background; never creates expenses',
  })
  @Scopes(ApiScope.TAX_WRITE)
  syncElectronicInvoices(
    @CurrentUser() user: JwtPayload,
    @Args('fiscalYear', { type: () => Int }) fiscalYear: number,
  ): Promise<ElectronicInvoiceSyncResult> {
    return this.scanService.start(user.sub, fiscalYear);
  }

  @ResolveField(() => [ElectronicInvoiceFileKind], {
    description: 'Support files available at GET /tax/invoices/:id/files/:kind',
  })
  async fileKinds(
    @Parent() invoice: WithFileKinds,
  ): Promise<ElectronicInvoiceFileKind[]> {
    if (invoice.fileKinds) {
      return invoice.fileKinds;
    }
    const kinds = await this.invoicesService.fileKinds([invoice.id]);
    return kinds.get(invoice.id) ?? [];
  }
}
