import winston from 'winston';
import Transport from 'winston-transport';
import DailyRotateFile from 'winston-daily-rotate-file';

/** 將相同的結構化日誌送至主控台及按 UTC 日期輪替的檔案。 */
export function createLogger(level: string, dirname = 'logs') {
  const consoleTransport = new winston.transports.Console({ forceConsole: true });
  const daily = new DailyRotateFile({
    dirname,
    filename: 'application-%DATE%.log',
    datePattern: 'YYYY-MM-DD',
    utc: true,
    maxFiles: '14d',
  });
  // Winston's CommonJS declarations expose different transport constructor types.
  function isTransport(value: unknown): value is winston.transport {
    return value instanceof Transport;
  }
  const transports: unknown[] = [consoleTransport, daily];
  if (!transports.every(isTransport)) throw new Error('Incompatible Winston transport');
  return winston.createLogger({
    level,
    format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
    transports,
  });
}

export type AppLogger = Pick<winston.Logger, 'info' | 'error'>;
