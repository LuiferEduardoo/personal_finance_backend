import { join } from 'path';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppResolver } from './app.resolver';
import { AppService } from './app.service';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { ArticlesModule } from './articles/articles.module';
import { AuthModule } from './auth/auth.module';
import { BudgetsModule } from './budgets/budgets.module';
import { CategoriesModule } from './categories/categories.module';
import { formatError } from './common/graphql/format-error';
import { databaseConfig } from './config/database.config';
import { InstallmentsModule } from './installments/installments.module';
import { InvestmentsModule } from './investments/investments.module';
import { InvoicesModule } from './invoices/invoices.module';
import { LoansModule } from './loans/loans.module';
import { MailModule } from './mail/mail.module';
import { McpModule } from './mcp/mcp.module';
import { MarketDataModule } from './market-data/market-data.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PaymentMethodsModule } from './payment-methods/payment-methods.module';
import { ProductsModule } from './products/products.module';
import { RecurringExpensesModule } from './recurring-expenses/recurring-expenses.module';
import { ShoppingListsModule } from './shopping-lists/shopping-lists.module';
import { TagsModule } from './tags/tags.module';
import { TaxModule } from './tax/tax.module';
import { TransactionsModule } from './transactions/transactions.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: databaseConfig,
    }),
    ScheduleModule.forRoot(),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), 'src/schema.gql'),
      sortSchema: true,
      playground: process.env.NODE_ENV !== 'production',
      formatError,
    }),
    UsersModule,
    ApiKeysModule,
    AuthModule,
    CategoriesModule,
    PaymentMethodsModule,
    InstallmentsModule,
    TransactionsModule,
    TagsModule,
    ProductsModule,
    ShoppingListsModule,
    ArticlesModule,
    RecurringExpensesModule,
    InvoicesModule,
    MarketDataModule,
    NotificationsModule,
    InvestmentsModule,
    MailModule,
    BudgetsModule,
    LoansModule,
    TaxModule,
    McpModule,
  ],
  controllers: [AppController],
  providers: [AppService, AppResolver],
})
export class AppModule {}
