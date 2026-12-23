import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import { config, connectDatabase } from "./database/config";
import { ensureMigrated, runMigrations } from "./database/migrate";
import fuelSettingsRoutes from "./routes/fuelSettingsRoutes";
import fuelLogsRoutes from "./routes/fuelLogsRoutes";
import maintenanceRoutes from "./routes/maintenanceRoutes";
import expensesRoutes from "./routes/expensesRoutes";
import syncRoutes from "./routes/syncRoutes";

const app = express();

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser requests (no Origin header) or all origins when none are configured
      if (!origin || config.allowedOrigins.length === 0) {
        callback(null, true);
        return;
      }

      if (config.allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
  })
);
app.use(express.json());

app.get("/", (_request: Request, response: Response) => {
  response.json({
    message: "Mileage Calculator API is running",
  });
});

// Ensures schema exists once per runtime isolate (handles Cloudflare Workers cold starts)
app.use(
  "/api",
  async (_request: Request, _response: Response, next: NextFunction) => {
    try {
      await ensureMigrated();
      next();
    } catch (error) {
      next(error);
    }
  }
);

app.use("/api/settings/fuel-price", fuelSettingsRoutes);
app.use("/api/logs", fuelLogsRoutes);
app.use("/api/maintenance", maintenanceRoutes);
app.use("/api/expenses", expensesRoutes);
app.use("/api/sync", syncRoutes);

app.use((_request: Request, response: Response) => {
  response.status(404).json({ error: "Route not found" });
});

app.use(
  (error: Error, _request: Request, response: Response, _next: NextFunction) => {
    console.error("Unhandled server error:", error.message);
    response.status(500).json({ error: error.message || "Internal server error" });
  }
);

export const startServer = async (): Promise<void> => {
  try {
    await connectDatabase();
    await runMigrations();

    app.listen(config.port, () => {
      console.log(`Server is running on port ${config.port}`);
      console.log("Postgres database connected");
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Unable to connect to Postgres database", message);
    process.exit(1);
  }
};

// Only start the Node listener when executed directly (not when imported by worker.mjs)
const isDirectRun =
  typeof require !== "undefined" &&
  typeof module !== "undefined" &&
  require.main === module;

if (isDirectRun) {
  startServer();
}

export default app;
