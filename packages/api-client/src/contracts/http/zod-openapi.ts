// Gives every zod schema its `.openapi()` method. Each contract that calls it imports this file,
// because the mobile app loads contracts one at a time and in no fixed order.
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'

extendZodWithOpenApi(z)
