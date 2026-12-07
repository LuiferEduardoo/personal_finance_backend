import { Field, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

export enum ElectronicInvoiceSyncState {
  STARTED = 'started',
  ALREADY_RUNNING = 'already_running',
}

registerEnumType(ElectronicInvoiceSyncState, {
  name: 'ElectronicInvoiceSyncState',
});

@ObjectType({
  description:
    'The scan runs in the background; new invoices appear in electronicInvoices',
})
export class ElectronicInvoiceSyncResult {
  @Field(() => Int)
  fiscalYear: number;

  @Field(() => ElectronicInvoiceSyncState)
  state: ElectronicInvoiceSyncState;
}
