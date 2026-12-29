import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

// 在各模組宣告 Schema 前啟用 OpenAPI 擴充，讓驗證規則也能用於文件生成。
extendZodWithOpenApi(z);
export { z };
