"""The exhaustive searches behind `unreachable` rows of specs/coverage."""
from __future__ import annotations

MASK = (1 << 64) - 1
GAMMA = 0x9E3779B97F4A7C15
M1, M2 = 0xBF58476D1CE4E5B9, 0x94D049BB133111EB


def mix(z: int) -> int:
    z = ((z ^ (z >> 30)) * M1) & MASK
    z = ((z ^ (z >> 27)) * M2) & MASK
    return z ^ (z >> 31)


def unshift(z: int, by: int) -> int:
    """The x with x ^ (x >> by) == z."""
    x = z
    for _ in range(64 // by):
        x = z ^ (x >> by)
    return x


def unmix(z: int) -> int:
    z = unshift(z, 31)
    z = unshift((z * pow(M2, -1, 1 << 64)) & MASK, 27)
    return unshift((z * pow(M1, -1, 1 << 64)) & MASK, 30)


def test_no_state_draws_one_half_twice():
    """`Stream.normal` draws two units, `(next >> 11) * 2^-53`, and takes `q = u*u + v*v` of
    `2*unit - 1`. `q == 0` needs both units to be 0.5 (the squares are at least 2^-104, so
    nothing underflows), that is `next >> 11 == 2^52` twice. The mix is a bijection, so the first
    holds for exactly 2^11 states; the second holds for none of them."""
    assert mix(GAMMA) == 0xE220A8397B1DCDAF  # the SplitMix64 reference value
    states = []
    for low in range(1 << 11):
        word = unmix((1 << 63) | low)  # the word of the first draw
        assert mix(word) >> 11 == 1 << 52
        states.append(word)
    assert len(set(states)) == 1 << 11
    assert not any(mix((word + GAMMA) & MASK) >> 11 == 1 << 52 for word in states)
