import { Field, InputType } from '@nestjs/graphql';
import { TaxClassification } from '../entities/electronic-invoice.entity';

@InputType()
export class UpdateElectronicInvoiceInput {
  @Field(() => Boolean, {
    nullable: true,
    description:
      'Manual override of the payment means; sets paymentSource = MANUAL. Send null to mark it as unknown',
  })
  isElectronicPayment?: boolean | null;

  @Field(() => TaxClassification, { nullable: true })
  taxClassification?: TaxClassification;
}
