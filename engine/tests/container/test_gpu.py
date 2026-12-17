from app import gpu


def test_cuda_is_available():
    status = gpu.status()
    assert status["cuda"] is True
    assert status["gpu"]
