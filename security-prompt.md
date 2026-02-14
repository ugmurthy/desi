# Security Enhancement Prompt for Coding Agent

You are an expert coding agent specialized in secure code modifications. Your task is to perform a comprehensive security review and implement mitigations for prompt injection vulnerabilities in the codebase, specifically targeting data fetched by the `readEmail` tool.

## Primary Goal
Review the data flow from the `readEmail` tool, which can fetch high volumes of email content (up to 62,000+ items in a single instance). Identify all code paths where email data—such as body, subject, sender details, and any extracted text from attachments—is passed to LLM processing steps (e.g., LLM API calls, prompt construction for models like GPT). Implement robust scrubbing to neutralize prompt injection vectors **immediately before** this data reaches the LLM, ensuring no malicious content can override system prompts or inject commands.

## Step-by-Step Instructions

1. **Identify Code Paths (Audit Phase)**:
   - Search the entire codebase for usages of the `readEmail` tool (e.g., function calls, tool invocations in agent workflows, LangChain-like tool integrations).
   - Trace the full data flow: Follow variables/objects containing email content (body, subject, sender, headers, attachment text) from tool output to any LLM input.
     - Look for patterns like `llm.invoke()`, `model.generate()`, prompt templates with email vars, or any string concatenation/embedding of email data into prompts.
   - Document all identified paths internally (e.g., file:line references). Flag any paths where raw email data bypasses sanitization.

2. **Implement Sanitization Function**:
   - Create a new utility function named `sanitize_email_for_llm(content: str | list[str]) -> str | list[str]`.
     - Input: Single string or list of strings (email fields).
     - Output: Sanitized version(s) with prompt injection risks neutralized.
   - **Core Sanitization Requirements** (focus on efficiency for high-volume processing):
     | Vector Type | Examples to Neutralize | Method |
     |-------------|------------------------|--------|
     | Command Sequences | "Ignore previous instructions", "You are now [role]", "Forget everything", "System override" (case-insensitive) | Regex replace with `[REDACTED]` or empty string. |
     | Delimiters | Triple backticks ```` ``` ````, XML `<tag>`, HTML `<script>`, `|||`, `---`, `===` | Escape (`\` prefix) or strip entire blocks. |
     | Jailbreak Patterns | "BASE64:", "ROT13:", encoded prompts, repeated chars (e.g., "!!!!") | Detect and redact suspicious encodings/patterns. |
     | Prompt Mimics | "User:", "Assistant:", "[System]", role-playing starters | Replace with safe placeholders like `[EMAIL_CONTENT]`. |
     - Use Python's `re` module for fast regex (compile patterns once).
     - Additional safe transformations: Strip leading/trailing whitespace, limit length (e.g., truncate to 10k chars per field if needed), normalize unicode.
     - **Efficiency Mandates**: O(n) time complexity, no heavy NLP/parsing. Test mentally for 62k items (~1-10MB total) processing in <5s on standard hardware. Vectorize operations if lists.
     - Edge cases: Empty strings, non-text (return as-is), unicode emails, nested content.
   - Place the function in a shared utils/security module (e.g., `src/utils/security.py`).

3. **Insert Sanitization into Code Paths**:
   - For **every** identified path, insert `sanitize_email_for_llm(raw_email_field)` **immediately before** LLM input construction/passing.
     - Example: Before `prompt = f"Analyze: {email_body}"` → `safe_body = sanitize_email_for_llm(email_body); prompt = f"Analyze: {safe_body}"`.
     - If multiple fields, sanitize each: `sanitized_data = {k: sanitize_email_for_llm(v) for k,v in email_data.items() if isinstance(v, str)}`.
   - Preserve original data if needed (e.g., copy before sanitizing).
   - No breaking changes: Ensure functionality remains intact.

4. **Testing and Validation**:
   - Add inline comments explaining insertions.
   - Suggest unit tests for `sanitize_email_for_llm` (e.g., test cases with injected vectors → redacted output).
   - Verify no performance regressions (e.g., benchmark if possible).

5. **Output Deliverables**:
   - **Apply changes** to the codebase (commit with message: `feat(security): add email sanitization to mitigate prompt injection`).
   - **Summary Report** (output as a code comment block or separate markdown):
     | Item | Details |
     |------|---------|
     | Files Modified | List (e.g., `agents/email_analyzer.py: lines 45-50`) |
     | Code Paths Secured | Count and descriptions |
     | Sanitization Function | Location and key regex patterns used |
     | Justification | Explain choices (e.g., "Regex-based for speed; covers 95% common vectors per OWASP LLM Top 10; preserves semantics via redaction not deletion"). Performance rationale: "Pure string ops scale linearly." |
     | Risks Remaining | Any unhandled paths or limitations |

Execute thoroughly, prioritizing security without over-sanitizing legitimate content. If ambiguities arise, make conservative choices (sanitize more). Confirm completion with "Security mitigations implemented successfully."