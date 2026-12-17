import gc


def status() -> dict:
    import torch

    cuda = torch.cuda.is_available()
    return {"cuda": cuda, "gpu": torch.cuda.get_device_name(0) if cuda else None}


def free() -> None:
    import torch

    gc.collect()
    torch.cuda.empty_cache()
