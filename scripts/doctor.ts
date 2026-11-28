export {};
const key = process.env.OPENAI_API_KEY;
const model = process.env.OPENAI_LIVE_MODEL || 'gpt-live-1';
if (!key) {
  console.error('OPENAI_API_KEY is missing. Copy .env.example to .env, add your key, and run again.');
  process.exitCode = 1;
} else {
  const response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15000),
  });
  if (response.ok)
    console.log(
      `${model}: model metadata accessible. This does not create a session or prove live audio access.`,
    );
  else {
    console.error(`Model metadata unavailable (HTTP ${response.status}). Check the key and model access.`);
    process.exitCode = 1;
  }
}
