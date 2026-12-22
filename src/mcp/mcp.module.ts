import { Module } from '@nestjs/common';
import { GraphqlExecutorService } from './graphql-executor.service';
import { McpController } from './mcp.controller';

// ApiKeysService llega por ApiKeysModule, que es global
@Module({
  controllers: [McpController],
  providers: [GraphqlExecutorService],
})
export class McpModule {}
