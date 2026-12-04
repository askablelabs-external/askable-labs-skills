import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { defaultConfig } from './config.ts';
import { createServer } from './server.ts';

createServer({ config: defaultConfig() })
  .connect(new StdioServerTransport())
  .catch((error: unknown) => {
    process.stderr.write(`kw-uploader could not start: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
