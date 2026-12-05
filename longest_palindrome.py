def longest_palindromic_substring(s: str) -> str:
    """Find the longest palindromic substring of `s` using Manacher's algorithm.

    Runs in O(n) time and O(n) space. If multiple longest palindromes
    exist, the leftmost one is returned. An empty input returns an
    empty string.

    Args:
        s: The input string to search.

    Returns:
        The longest palindromic substring of `s`.
    """
    if not s:
        return ""

    # Transform: insert separators so every palindrome has odd length.
    t = "#" + "#".join(s) + "#"
    n = len(t)
    p = [0] * n          # p[i] = radius of palindrome centered at t[i]
    center = right = 0   # rightmost palindrome seen so far

    for i in range(n):
        if i < right:
            p[i] = min(right - i, p[2 * center - i])
        # Expand around center i.
        while (
            i - p[i] - 1 >= 0
            and i + p[i] + 1 < n
            and t[i - p[i] - 1] == t[i + p[i] + 1]
        ):
            p[i] += 1
        if i + p[i] > right:
            center, right = i, i + p[i]

    # Locate the longest palindrome in the transformed string.
    # Ties are broken toward the leftmost palindrome (strictly greater wins).
    max_len, center_index = 0, 0
    for i, length in enumerate(p):
        if length > max_len:
            max_len, center_index = length, i
    start = (center_index - max_len) // 2  # map back to original indices
    return s[start : start + max_len]


if __name__ == "__main__":
    # Test case 1: classic even-length palindrome.
    assert longest_palindromic_substring("babad") == "bab"

    # Test case 2: even-length palindrome.
    assert longest_palindromic_substring("cbbd") == "bb"

    # Test case 3: all identical characters.
    assert longest_palindromic_substring("aaaa") == "aaaa"

    print("All tests passed.")
