MODEL_ID = "ibm-granite/granite-4.0-micro"
REVISION = "56111ae135df9c53a78c99028e7bc24035a9e979"  # pinned commit, so the weights never change under us
MAX_PROMPT_TOKENS = 12000  # longest prompt accepted, in the model's tokens
DEFAULT_NEW_TOKENS = 512  # answer length when the caller gives none

_cache: dict = {}


def _model():
    if "model" not in _cache:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, revision=REVISION)
        model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID, revision=REVISION, dtype=torch.bfloat16, device_map="cuda", use_safetensors=True
        )
        model.eval()
        _cache["model"] = (tokenizer, model)
    return _cache["model"]


def check_length(prompt_tokens: int) -> None:
    if prompt_tokens > MAX_PROMPT_TOKENS:
        raise ValueError(f"the prompt is {prompt_tokens} tokens; the limit is {MAX_PROMPT_TOKENS}")


def generate(messages: list[dict], max_tokens: int = DEFAULT_NEW_TOKENS) -> dict:
    import torch

    tokenizer, model = _model()
    ids = tokenizer.apply_chat_template(messages, add_generation_prompt=True, return_tensors="pt")
    prompt_tokens = ids.shape[1]
    check_length(prompt_tokens)
    ids = ids.to(model.device)
    with torch.no_grad():
        out = model.generate(
            ids,
            attention_mask=torch.ones_like(ids),
            max_new_tokens=max_tokens,
            do_sample=False,
            temperature=None,
            top_p=None,
            top_k=None,
        )
    new = out[0, prompt_tokens:]
    return {
        "text": tokenizer.decode(new, skip_special_tokens=True).strip(),
        "model": MODEL_ID,
        "prompt_tokens": prompt_tokens,
        "tokens": len(new),
    }


def unload() -> bool:
    loaded = bool(_cache)
    _cache.clear()
    return loaded
