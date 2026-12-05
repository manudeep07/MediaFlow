/**
 * Server-Sent Events manager.
 *
 * Maintains a registry of connected SSE client response streams, keyed by channel
 * (either a jobId or an owner channel `owner:<ownerId>`), and tracks open SSE
 * connection counts per owner.
 */
import { logger } from '../middleware/logger.js';

// Map<channel, Set<res>>
const clients = new Map();
// Map<ownerId, Set<res>>
const ownerConnections = new Map();
// WeakMap<res, ownerId>
const responseOwners = new WeakMap();

export function addSseClient(channel, res, ownerId = null) {
  if (!clients.has(channel)) {
    clients.set(channel, new Set());
  }
  clients.get(channel).add(res);

  if (ownerId) {
    if (!ownerConnections.has(ownerId)) {
      ownerConnections.set(ownerId, new Set());
    }
    ownerConnections.get(ownerId).add(res);
    responseOwners.set(res, ownerId);
  }

  logger.debug({ channel, total: clients.get(channel).size }, 'SSE client connected');
}

export function removeSseClient(channel, res, ownerId = null) {
  const set = clients.get(channel);
  if (set) {
    set.delete(res);
    if (set.size === 0) clients.delete(channel);
    logger.debug({ channel }, 'SSE client disconnected');
  }

  const resolvedOwner = ownerId || responseOwners.get(res);
  if (resolvedOwner) {
    const ownerSet = ownerConnections.get(resolvedOwner);
    if (ownerSet) {
      ownerSet.delete(res);
      if (ownerSet.size === 0) ownerConnections.delete(resolvedOwner);
    }
  }
}

export function getOwnerSseCount(ownerId) {
  if (!ownerId) return 0;
  return ownerConnections.get(ownerId)?.size || 0;
}

function sendToChannel(channel, message) {
  const subscribers = clients.get(channel);
  if (!subscribers) return;

  for (const res of subscribers) {
    try {
      res.write(message);
    } catch (err) {
      removeSseClient(channel, res);
    }
  }
}

export function broadcastJobEvent(jobId, eventType, payload, ownerId = null) {
  const message = `event: ${eventType}\ndata: ${JSON.stringify({ jobId, ...payload })}\n\n`;

  sendToChannel(jobId, message);
  if (ownerId) {
    sendToChannel(`owner:${ownerId}`, message);
  }
}

export function getSseClientCount() {
  let total = 0;
  for (const set of clients.values()) {
    total += set.size;
  }
  return total;
}
