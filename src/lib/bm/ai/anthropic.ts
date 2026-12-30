// Anthropic adapter for the controller (server only; the key never reaches the browser). Stable system prompt and tool
// definitions are cached; the assistant's content is returned raw so the next turn sends it back unchanged.
import Anthropic from '@anthropic-ai/sdk';
import type { ModelAdapter, ModelRequest, ModelTurn } from './controller.js';

export const MODELS = { architect: 'claude-sonnet-5-6', assistant: 'claude-haiku-5-5', verifier: 'claude-sonnet-5-6' } as const;

export function anthropicAdapter(apiKey: string, effort: 'low' | 'medium' = 'low'): ModelAdapter {
  const client = new Anthropic({ apiKey, maxRetries: 0 });   // retries are separate ledger reservations, never silent
  return {
    async call(req: ModelRequest): Promise<ModelTurn> {
      const tools = req.tools.map((t, i) => ({ ...t, ...(i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}) }));
      const msg: any = await (client.messages as any).create({
        model: req.model, max_tokens: req.maxTokens,
        system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
        tools, tool_choice: { type: 'auto' }, messages: req.messages,
        output_config: { effort },
      }, { signal: req.signal });
      const content: any[] = Array.isArray(msg.content) ? msg.content : [];
      const u = msg.usage || {};
      // uncached input, cache writes and cache reads are reported apart and priced apart (controller actualUsd)
      const input = u.input_tokens || 0, cacheWrite = u.cache_creation_input_tokens || 0, cacheRead = u.cache_read_input_tokens || 0;
      return {
        text: content.filter((b) => b.type === 'text').map((b) => b.text).join(''),
        toolCalls: content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input })),
        usage: { input, output: u.output_tokens || 0, cacheRead, cacheWrite },
        stop: msg.stop_reason === 'tool_use' ? 'tool_use' : msg.stop_reason === 'refusal' ? 'refusal' : msg.stop_reason === 'max_tokens' ? 'max_tokens' : 'end',
        raw: content,
      };
    },
  };
}
