import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "../core/logger";

const MAX_CONNECT_ATTEMPTS = 20;
const RETRY_DELAY_MS = 3000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Confirms the connected deployment is a replica set. Change Streams (docs/IMPLEMENTATION_PLAN.md
 * Phase 6) require one, and the plan's own decision is to never discover this late — a single
 * standalone `mongod` fails loudly here instead of quietly limping through until Phase 6.
 */
async function assertReplicaSet(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("assertReplicaSet called before a connection was established");
  }
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error(
      "MongoDB is not running as a replica set (no `setName` in the `hello` response). " +
        "Change Streams require one, even a single-node rs0. " +
        "See backend/docker/docker-compose.yml, or run `mongod --replSet rs0` + `rs.initiate()` locally.",
    );
  }
  logger.info({ replicaSet: hello.setName }, "MongoDB replica set confirmed");
}

export async function connectDb(): Promise<typeof mongoose> {
  let attempt = 0;
  // Patient retry loop for local/dev startup races (e.g. the replica-set init container in
  // docker-compose hasn't run rs.initiate() yet when this process first boots).
  for (;;) {
    attempt += 1;
    try {
      const connection = await mongoose.connect(env.MONGODB_URI, {
        serverSelectionTimeoutMS: 5000,
        maxPoolSize: env.MONGO_MAX_POOL_SIZE,
      });
      logger.info({ uri: redactUri(env.MONGODB_URI) }, "MongoDB connected");
      await assertReplicaSet();
      registerConnectionHandlers();
      return connection;
    } catch (err) {
      if (attempt >= MAX_CONNECT_ATTEMPTS) {
        logger.error({ err, attempt }, "MongoDB connection failed after max attempts, giving up");
        throw err;
      }
      logger.warn(
        { err: (err as Error).message, attempt, maxAttempts: MAX_CONNECT_ATTEMPTS },
        "MongoDB connection attempt failed, retrying",
      );
      await sleep(RETRY_DELAY_MS);
    }
  }
}

let shuttingDown = false;

function registerConnectionHandlers(): void {
  mongoose.connection.on("disconnected", () => {
    if (shuttingDown) {
      logger.info("MongoDB disconnected");
      return;
    }
    logger.warn("MongoDB connection lost — the driver will attempt to reconnect automatically");
  });
  mongoose.connection.on("reconnected", () => {
    logger.info("MongoDB reconnected");
  });
  mongoose.connection.on("error", (err) => {
    logger.error({ err }, "MongoDB connection error");
  });
}

export async function disconnectDb(): Promise<void> {
  shuttingDown = true;
  await mongoose.disconnect();
}

function redactUri(uri: string): string {
  return uri.replace(/\/\/([^:@/]+):([^@/]+)@/, "//$1:****@");
}
