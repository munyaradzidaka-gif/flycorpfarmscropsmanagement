// netlify/functions/ai-chat.js
// Secure server-side proxy for Anthropic Claude API calls.
// The API key never touches the browser — it lives only in Netlify env vars.

exports.handler = async (event) => {
  // ── 1. Only allow POST ──────────────────────────────────────────────────
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  // ── 2. Guard: API key must be set in Netlify env vars ──────────────────
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error('[ai-chat] ANTHROPIC_API_KEY environment variable is not set');
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: 'Server configuration error: API key not set. Add ANTHROPIC_API_KEY in Netlify → Site settings → Environment variables.',
      }),
    };
  }

  // ── 3. Parse and validate the request body ─────────────────────────────
  let payload;
  try {
    payload = JSON.parse(event.body);
  } catch {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Invalid JSON in request body' }),
    };
  }

  const { messages, system } = payload;

  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Request must include a non-empty messages array' }),
    };
  }

  // ── 4. Call the Anthropic API with a timeout ───────────────────────────
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000); // 25s timeout

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 800,
        system: system || '',
        messages,
      }),
    });

    clearTimeout(timeout);

    // ── 5. Surface Anthropic API errors clearly ──────────────────────────
    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`[ai-chat] Anthropic API error ${response.status}:`, errorBody);
      return {
        statusCode: response.status,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          error: `Anthropic API returned ${response.status}`,
          detail: errorBody,
        }),
      };
    }

    const data = await response.json();

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        // Restrict to your own domain in production if desired:
        // 'Access-Control-Allow-Origin': 'https://flycorpfarms-cropmanager.netlify.app',
        'Access-Control-Allow-Origin': '*',
      },
      body: JSON.stringify(data),
    };

  } catch (err) {
    clearTimeout(timeout);

    if (err.name === 'AbortError') {
      console.error('[ai-chat] Request to Anthropic timed out');
      return {
        statusCode: 504,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Request timed out. Please try again.' }),
      };
    }

    console.error('[ai-chat] Unexpected error:', err.message);
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Internal server error', detail: err.message }),
    };
  }
};
