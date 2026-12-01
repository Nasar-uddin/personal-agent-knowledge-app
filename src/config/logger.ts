import pino from "pino";
import { getConfig } from "./index.js";

export function createLogger(name = "personal-agent", destination?: pino.DestinationStream) {
  const config = getConfig();
  return pino(
    {
      name,
      level: config.logLevel,
      redact: {
        paths: [
          "req.headers.authorization",
          "headers.authorization",
          "*.token",
          "*.apiKey",
          "*.secret",
          "*.password",
        ],
        censor: "[REDACTED]",
      },
    },
    destination,
  );
}
