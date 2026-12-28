import sys

import anthropic

client = anthropic.Anthropic()  # picks up ant auth login or ANTHROPIC_API_KEY

try:
    response = client.messages.create(
        model="claude-opus-5-6",
        max_tokens=16000,
        thinking={"type": "adaptive", "display": "summarized"},
        output_config={"effort": "medium"},  # low | medium | high | xhigh | max
        messages=[
            {"role": "user", "content": "Explain what a Claude API call is in two sentences."}
        ],
    )
except anthropic.APIError as e:
    print(f"Claude API request failed: {e}", file=sys.stderr)
    sys.exit(1)

for block in response.content:
    if block.type == "text":
        print(block.text)
