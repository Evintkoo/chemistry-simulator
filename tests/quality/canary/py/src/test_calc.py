from calc import sign


def test_signs_without_zero():
    assert sign(3) == 1
    assert sign(-2) == -1
