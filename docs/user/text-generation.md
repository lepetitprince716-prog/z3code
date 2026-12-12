# Text generation models

T3 Code uses an LLM to generate thread titles. Configure the default in **Settings → Threads → Text generation model**.

A dedicated **text generator** can write titles without starting a coding agent for each request.

## Add a text generator

Open **Settings → Providers → Text generators → Add generator** and enter your OpenAI-compatible API's base URL. If the API requires a key, set it in the server environment and enter only the variable name, such as `OPENAI_API_KEY`. The endpoint is configured per environment, so `localhost` refers to that environment's server.

Click **Test** beside a model picker to verify the key works, or **Show models** to refresh the catalog. Disabling or removing a generator falls back to the environment's default text generation model.
