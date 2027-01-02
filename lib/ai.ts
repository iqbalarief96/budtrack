import { approvedEndpoint } from '@/lib/approved-endpoint'
import { extractToolCalls, stripToolCalls } from '@/lib/ai/actions/extract'

type ChatRole = 'system' | 'user' | 'assistant'

type ChatMessage = {
  role: ChatRole
  content: string | Array<Record<string, unknown>>
}

interface AIRequestParams {
  prompt: string
  provider: string
  apiKey: string
  model: string
  customEndpoint?: string | null
  timeoutMs?: number
  maxTokens?: number
  temperature?: number
}

interface ChatbotParams extends AIRequestParams {
  context?: string
  history?: Array<{ role: 'user' | 'assistant', content: string }>
}

type ProviderConfig = {
  name: string
  baseUrls: string[]
  headers?: Record<string, string>
  timeoutMs: number
}

class AIProviderError extends Error {
  constructor(message: string, public status?: number, public url?: string) {
    super(message)
    this.name = 'AIProviderError'
  }
}

function compactModel(provider: string, model: string): string {
  if (provider === 'deepseek') return model.replace(/^deepseek\//, '')
  return model
}


function providerConfig(params: AIRequestParams): ProviderConfig {
  const provider = params.provider.toLowerCase()
  const timeoutMs = params.timeoutMs ?? (params.prompt.includes('all time period') ? 60000 : 30000)

  if (provider === 'deepseek') {
    return {
      name: 'DeepSeek',
      baseUrls: ['https://api.deepseek.com/v1'],
      timeoutMs,
    }
  }

  if (provider === 'openrouter') {
    return {
      name: 'OpenRouter',
      baseUrls: ['https://openrouter.ai/api/v1'],
      timeoutMs,
      headers: {
        'HTTP-Referer': 'https://budtrack.iqbalarif.me',
        'X-Title': 'BudTrack',
      },
    }
  }

  if (provider === 'zai') {
    return {
      name: 'Z.ai',
      baseUrls: ['https://api.z.ai/api/coding/paas/v4'],
      timeoutMs,
    }
  }

  if (provider === 'custom') {
    const base = approvedEndpoint(params.customEndpoint)
    return {
      name: 'Custom provider',
      baseUrls: [base],
      timeoutMs,
    }
  }

  throw new Error(`Unsupported AI provider: ${params.provider}`)
}

function chatCompletionUrls(baseUrls: string[]): string[] {
  return baseUrls.map((base) => `${base}/chat/completions`)
}

async function readProviderText(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  let size = 0
  let text = ''
  const decoder = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > 2 * 1024 * 1024) {
      await reader.cancel()
      throw new Error('Provider response too large')
    }
    text += decoder.decode(value, { stream: true })
  }
}

function safeJson(text: string): any {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function extractMessage(payload: any): string {
  const choice = payload?.choices?.[0]
  const content = choice?.message?.content ?? choice?.text
  if (Array.isArray(content)) {
    return content.map((part) => part?.text ?? '').join('').trim()
  }
  return typeof content === 'string' ? content.trim() : ''
}

function extractSseDelta(line: string): string {
  if (!line.startsWith('data:')) return ''
  const data = line.slice(5).trim()
  if (!data || data === '[DONE]') return ''

  const payload = safeJson(data)
  const choice = payload?.choices?.[0]
  const content = choice?.delta?.content ?? choice?.message?.content ?? choice?.text ?? ''
  if (Array.isArray(content)) return content.map((part) => part?.text ?? '').join('')
  return typeof content === 'string' ? content : ''
}

function extractSseMessage(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter((line) => line && line !== '[DONE]')
    .map((line) => {
      const payload = safeJson(line)
      const choice = payload?.choices?.[0]
      const content = choice?.delta?.content ?? choice?.message?.content ?? choice?.text ?? ''
      if (Array.isArray(content)) return content.map((part) => part?.text ?? '').join('')
      return typeof content === 'string' ? content : ''
    })
    .join('')
    .trim()
}

function stripReasoning(text: string): string {
  return text
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*(?:The user is asking|We need answer|I should|I need to)[\s\S]*?(?=\n\n|OK|#{1,3}\s|\*\*)/i, '')
    .trim()
}

function parseChatResponse(text: string): string {
  const json = safeJson(text)
  const direct = json ? stripReasoning(extractMessage(json)) : ''
  if (direct) return direct

  const streamed = stripReasoning(extractSseMessage(text))
  if (streamed) return streamed

  throw new Error('Invalid AI response format')
}

async function postChatCompletion(params: AIRequestParams, messages: ChatMessage[]): Promise<string> {
  const cfg = providerConfig(params)
  const urls = chatCompletionUrls(cfg.baseUrls)
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), cfg.timeoutMs)
  const failures: string[] = []

  try {
    for (const url of urls) {
      try {
        const response = await fetch(url, {
          redirect: 'error',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json, text/event-stream',
            'Authorization': `Bearer ${params.apiKey}`,
            ...cfg.headers,
          },
          body: JSON.stringify({
            model: compactModel(params.provider.toLowerCase(), params.model),
            messages,
            temperature: params.temperature ?? 0.7,
            max_tokens: params.maxTokens ?? 2000,
            stream: false,
          }),
          signal: controller.signal,
        })

        const text = await readProviderText(response)
        if (!response.ok) {
          failures.push(`HTTP ${response.status}`)
          continue
        }

        return parseChatResponse(text)
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new Error(`${cfg.name} request timed out after ${Math.round(cfg.timeoutMs / 1000)}s`)
        }
        failures.push('request failed')
      }
    }
  } finally {
    clearTimeout(timeoutId)
  }

  throw new AIProviderError(`${cfg.name} failed: ${failures.join('; ')}`)
}

export async function generateAIResponse(params: AIRequestParams): Promise<string> {
  try {
    return await postChatCompletion(params, [{ role: 'user', content: params.prompt }])
  } catch (error) {
    throw error
  }
}

export const __aiTest = {
  safeJson,
  extractSseMessage,
  parseChatResponse,
  extractSseDelta,
  chatCompletionUrls,
}

const MAX_HISTORY_CHARS = 6000
const MAX_HISTORY_MESSAGE_CHARS = 1200
const MAX_PROMPT_CHARS = 24000

function truncateMiddle(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.6)
  const tail = max - head - 20
  return `${text.slice(0, head)}\n...[truncated]...\n${text.slice(-tail)}`
}

function trimHistory(history?: Array<{ role: 'user' | 'assistant', content: string }>) {
  if (!history?.length) return []

  const trimmed = history
    .slice(-10)
    .map((msg) => ({ ...msg, content: truncateMiddle(msg.content, MAX_HISTORY_MESSAGE_CHARS) }))

  // Drop oldest turns until the serialized history fits the char budget.
  while (trimmed.length > 1) {
    const size = trimmed.reduce((sum, msg) => sum + msg.content.length, 0)
    if (size <= MAX_HISTORY_CHARS) break
    trimmed.shift()
  }

  return trimmed
}

export function buildChatbotPrompt(params: ChatbotParams): string {
  const { prompt, context, history } = params

  let fullPrompt = "You are a helpful financial assistant for BudTrack, a personal finance app. "
  fullPrompt += "Provide friendly, informative and concise responses about financial topics. "
  fullPrompt += "Focus on practical advice related to budgeting, saving, investing, and general personal finance. "
  fullPrompt += "Don't recommend specific financial products or services by name unless explicitly asked. "
  fullPrompt += "Keep answers brief, friendly, and easy to understand.\n\n"
  fullPrompt += "Use Markdown formatting in your responses: **bold** for emphasis, *italics* for secondary emphasis, "
  fullPrompt += "bullet points for lists, `code` for numbers/percentages, and headings (## or ###) for sections.\n"
  fullPrompt += "Never expose reasoning, chain-of-thought, <thinking>, <think>, analysis, or meta commentary. Return final user-facing answer only.\n\n"

  if (context) {
    fullPrompt += `User Context: ${context}\n\n`
  }

  if (history && history.length > 0) {
    const safeHistory = trimHistory(history)
    if (safeHistory.length > 0) {
      fullPrompt += "Conversation History:\n"
      safeHistory.forEach((msg) => {
        fullPrompt += `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}\n`
      })
      fullPrompt += "\n"
    }
  }

  fullPrompt += "BudTrack action proposal rules:\n"
  fullPrompt += "You may propose up to 3 actions using <BUDTRACK_TOOL_CALLS>{...}</BUDTRACK_TOOL_CALLS> at the very end.\n"
  fullPrompt += "Supported tools: create_budget, create_goal, create_alert, open_page, ask_followup.\n"
  fullPrompt += "Never say an action was created. Never auto-create. User must confirm.\n"
  fullPrompt += "Only propose actions grounded in wallet/category data from context.\n"
  fullPrompt += "If details are missing, propose ask_followup instead.\n"
  fullPrompt += "Tool JSON shape: {\"actions\":[{\"id\":\"...\",\"tool\":\"create_budget\",\"label\":\"...\",\"confidence\":0.8,\"reason\":\"...\",\"payload\":{...}}]}\n\n"

  fullPrompt += `User's Question: ${prompt}\n\nYour helpful response:`
  return truncateMiddle(fullPrompt, MAX_PROMPT_CHARS)
}

async function* streamChatCompletion(params: AIRequestParams, messages: ChatMessage[]): AsyncGenerator<string> {
  const cfg = providerConfig(params)
  const urls = chatCompletionUrls(cfg.baseUrls)
  const failures: string[] = []

  for (const url of urls) {
    const controller = new AbortController()
    const timeoutMs = params.timeoutMs ?? cfg.timeoutMs
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetch(url, {
        redirect: 'error',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream, application/json',
          'Authorization': `Bearer ${params.apiKey}`,
          ...cfg.headers,
        },
        body: JSON.stringify({
          model: compactModel(params.provider.toLowerCase(), params.model),
          messages,
          temperature: params.temperature ?? 0.7,
          max_tokens: params.maxTokens ?? 2000,
          stream: true,
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        await response.body?.cancel()
        failures.push(`HTTP ${response.status}`)
        continue
      }

      if (!response.body) throw new Error('Provider returned empty stream')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          const delta = extractSseDelta(line)
          if (delta) yield delta
        }
      }

      buffer += decoder.decode()
      for (const line of buffer.split(/\r?\n/)) {
        const delta = extractSseDelta(line)
        if (delta) yield delta
      }

      return
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`${cfg.name} stream timed out after ${Math.round(timeoutMs / 1000)}s`)
      }
      failures.push('request failed')
    } finally {
      clearTimeout(timeoutId)
    }
  }

  throw new AIProviderError(`${cfg.name} stream failed: ${failures.join('; ')}`)
}

export function parseChatbotToolCalls(text: string) {
  return {
    visibleText: stripToolCalls(text),
    proposedActions: extractToolCalls(text),
  }
}

export async function* streamChatbotResponse(params: ChatbotParams): AsyncGenerator<string> {
  const fullPrompt = buildChatbotPrompt(params)
  yield* streamChatCompletion(
    {
      ...params,
      prompt: fullPrompt,
      timeoutMs: params.timeoutMs ?? 120000,
      maxTokens: params.maxTokens ?? 2000,
    },
    [{ role: 'user', content: fullPrompt }]
  )
}

/**
 * Generate a financial chatbot response to a user question
 * 
 * @param params Parameters including prompt, provider, apiKey, model, and optional chat context/history
 * @returns AI-generated response to the financial query
 */
export async function generateChatbotResponse(params: ChatbotParams): Promise<string> {
  try {
    const fullPrompt = buildChatbotPrompt(params)

    const raw = await generateAIResponse({
      ...params,
      prompt: fullPrompt,
      timeoutMs: params.timeoutMs ?? 60000,
      maxTokens: params.maxTokens ?? 900,
    })

    return parseChatbotToolCalls(raw).visibleText
  } catch (error) {
    throw error
  }
}

/**
 * Analyze transaction data to detect unusual spending patterns
 * 
 * @param params Parameters including the transaction data and user financial context
 * @returns Analysis of unusual spending with recommendations
 */
export async function detectUnusualSpending(
  params: AIRequestParams & {
    recentTransactions: any[],
    historicalData: any
  }
): Promise<{
  unusual: boolean,
  category?: string,
  amount?: number,
  reason?: string,
  recommendation?: string
}> {
  try {
    const { recentTransactions, historicalData, provider, apiKey, model, customEndpoint } = params;

    // Create a prompt for analyzing unusual spending
    let prompt = "Analyze the following recent transactions and detect any unusual spending patterns ";
    prompt += "compared to the user's historical spending behavior. ";
    prompt += "Only identify truly significant deviations that would be worth alerting the user about.\n\n";

    // Include recent transactions data
    prompt += "Recent Transactions:\n";
    prompt += JSON.stringify(recentTransactions) + "\n\n";

    // Include historical spending data for context
    prompt += "Historical Spending Patterns:\n";
    prompt += JSON.stringify(historicalData) + "\n\n";

    prompt += "Respond in JSON format with the following structure:\n";
    prompt += "{\n";
    prompt += '  "unusual": boolean, // true if unusual spending detected\n';
    prompt += '  "category": string, // category with unusual spending (if unusual is true)\n';
    prompt += '  "amount": number, // the unusual amount spent (if unusual is true)\n';
    prompt += '  "reason": string, // brief explanation of why this is unusual (if unusual is true)\n';
    prompt += '  "recommendation": string // brief recommendation for the user (if unusual is true)\n';
    prompt += "}\n";

    const response = await generateAIResponse({
      prompt,
      provider,
      apiKey,
      model,
      customEndpoint
    });

    // Parse the JSON response
    try {
      return JSON.parse(response);
    } catch (e) {
      return { unusual: false };
    }
  } catch (error) {
    return { unusual: false };
  }
}

export async function generateVisionResponse(params: AIRequestParams & { imageBase64: string }): Promise<string> {
  try {
    const { prompt, imageBase64, provider, apiKey, model } = params;

    if (!apiKey) {
      throw new Error('No API key provided. Please configure your API key in Settings.');
    }

    // Custom (OpenAI-compatible) endpoint: send a multimodal chat completion to
    // the user's own endpoint. Previously 'custom' fell through to the
    // OpenRouter branch below, which sent the custom endpoint's key to
    // openrouter.ai (always failing, and leaking the key to a third party).
    if (provider === 'custom') {
      const dataUrl = imageBase64.startsWith('data:image')
        ? imageBase64
        : `data:image/jpeg;base64,${imageBase64}`;
      return await postChatCompletion(
        { ...params, temperature: 0.1, maxTokens: params.maxTokens ?? 2000, timeoutMs: params.timeoutMs ?? 60000 },
        [{
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        }]
      );
    }

    const visionSignal = AbortSignal.timeout(60000)

    // Google Gemini Direct API
    if (provider === 'google') {

      // Map model names to Gemini API format
      // Remove provider prefix (google/, openai/, etc)
      let geminiModel = model.replace('google/', '').replace('openai/', '');

      // Map to valid Gemini API model names
      // Try with -latest suffix first, fallback if needed
      let apiVersion = 'v1';

      if (geminiModel.includes('flash-1.5') || geminiModel.includes('1.5-flash') || geminiModel === 'gemini-flash') {
        geminiModel = 'gemini-1.5-flash-latest';
        apiVersion = 'v1';
      } else if (geminiModel.includes('1.5-pro')) {
        geminiModel = 'gemini-1.5-pro-latest';
        apiVersion = 'v1';
      } else if (geminiModel.includes('2.0')) {
        // Gemini 2.0 experimental models
        geminiModel = 'gemini-2.0-flash-exp';
        apiVersion = 'v1beta';
      } else if (geminiModel.includes('vision')) {
        geminiModel = 'gemini-pro-vision';
        apiVersion = 'v1';
      } else {
        // Default to 1.5-flash-latest
        geminiModel = 'gemini-1.5-flash-latest';
        apiVersion = 'v1';
      }

      // Strip data URL prefix - Gemini expects raw base64 without prefix
      const base64Only = imageBase64.replace(/^data:image\/[^;]+;base64,/, '');

      const apiUrl = `https://generativelanguage.googleapis.com/${apiVersion}/models/${geminiModel}:generateContent`;

      const response = await fetch(apiUrl, {
        redirect: 'error',
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: 'image/jpeg',
                  data: base64Only
                }
              }
            ]
          }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 2000,
          }
        }),
        signal: visionSignal
      });



      if (!response.ok) {
        throw new Error(`Gemini HTTP ${response.status}`);
      }

      const data = JSON.parse(await readProviderText(response));
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!text) {
        throw new Error('Invalid response format from Gemini API');
      }

      return text;
    }

    // OpenAI Direct API
    if (provider === 'openai') {

      // Remove provider prefix (openai/, google/, etc)
      let openaiModel = model.replace('openai/', '').replace('google/', '');

      // Strip existing data URL prefix to avoid double prefix
      const base64Only = imageBase64.replace(/^data:image\/[^;]+;base64,/, '');

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        redirect: 'error',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: openaiModel || 'gpt-4o-mini',
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: prompt
                },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:image/jpeg;base64,${base64Only}`
                  }
                }
              ]
            }
          ],
          temperature: 0.1,
          max_tokens: 2000
        }),
        signal: visionSignal
      });



      if (!response.ok) {
        throw new Error(`OpenAI HTTP ${response.status}`);
      }

      const data = JSON.parse(await readProviderText(response));
      const message = data.choices?.[0]?.message?.content;

      if (!message) {
        throw new Error('Invalid response format from OpenAI API');
      }

      return message;
    }

    if (provider !== 'openrouter') {
      throw new Error('Unsupported vision provider')
    }

    // Strip existing data URL prefix to avoid double prefix
    const base64Only = imageBase64.replace(/^data:image\/[^;]+;base64,/, '');

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://budtrack.vercel.app',
        'X-Title': 'Budtrack'
      },
      body: JSON.stringify({
        model: model,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: prompt
              },
              {
                type: "image_url",
                image_url: {
                  url: `data:image/jpeg;base64,${base64Only}`
                }
              }
            ]
          }
        ],
        temperature: 0.1,
        max_tokens: 2000
      }),
      signal: visionSignal
    });



    if (!response.ok) {
      throw new Error(`OpenRouter HTTP ${response.status}`);
    }

    const data = JSON.parse(await readProviderText(response));
    const choice = data.choices?.[0];
    const message = choice?.message?.content;

    if (!message) {
      throw new Error('Invalid response format from Vision API');
    }

    return message;
  } catch (error) {
    throw error;
  }
}
