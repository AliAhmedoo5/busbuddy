import {
  handleNodeChatRequest,
  type NodeLikeRequest,
  type NodeLikeResponse,
} from '../src/server/chatHandler.js';

export default async function handler(
  req: NodeLikeRequest,
  res: NodeLikeResponse
): Promise<void> {
  await handleNodeChatRequest(req, res);
}
