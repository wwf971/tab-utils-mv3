# ranks: the order of windows, of the tabs of a window, of the things of a bookmark folder, each
# kept as a text of its own, so that moving one thing changes one text (the same rule and the same
# answers as rank.js of react-comp-misc's Material UI kit, which the pages order with).
#
#   rank_between(low, high) -> a rank that sorts after low and before high ('' : no bound on that side)
#   rank_list_between(low, high, count) -> count ranks between them, spread evenly
#   rank_move(id_list, rank_of, moved_id_list, index) -> { id: rank } of what changes
#
# A rank is a text of the digits 0-9a-z, compared as texts are: 'i' < 'r' < 'ri'. Between two of them
# there is always another, a digit longer when they stand next to each other, so nothing else is ever
# renumbered. No rank ends in 0: nothing sorts between 'a' and 'a0'.
#
# standalone: the standard library.

from typing import Iterable, List, Optional

ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
BASE = len(ALPHABET)


def rank_is(rank) -> bool:
    return isinstance(rank, str) and bool(rank) and all(char in ALPHABET for char in rank) and not rank.endswith('0')


def rank_between(low: Optional[str] = '', high: Optional[str] = '') -> str:
    """a rank after low and before high; either may be empty (the first, the last)"""
    low, high = low or '', high or ''
    if high and low >= high:
        raise ValueError(f'no rank stands between {low!r} and {high!r}')
    out = ''
    index = 0
    while True:
        digit_low = ALPHABET.index(low[index]) if index < len(low) else 0
        digit_high = ALPHABET.index(high[index]) if index < len(high) else BASE
        if digit_high - digit_low > 1:
            return out + ALPHABET[(digit_low + digit_high) // 2]
        # the same digit, or two next to each other: it is kept, and the rank is a digit longer.
        # Past two digits next to each other the upper bound holds no more
        out += ALPHABET[digit_low]
        if digit_high != digit_low:
            high = ''
        index += 1


def rank_list_fill(rank_list: Iterable[Optional[str]]) -> List[str]:
    """the ranks of things standing in an order, those that have none given one between their
    neighbours; one out of order (not after the one before it) is given a new one too"""
    given = [rank if rank_is(rank) else '' for rank in rank_list]
    out: List[str] = []
    for index, rank in enumerate(given):
        low = out[-1] if out else ''
        if rank and rank > low:
            out.append(rank)
            continue
        high = next((later for later in given[index + 1:] if later and later > low), '')
        out.append(rank_between(low, high))
    return out


def rank_list_between(low: Optional[str] = '', high: Optional[str] = '', count: int = 1) -> List[str]:
    """count ranks after low and before high, in order, spread evenly over the room between them:
    as few digits as that room allows. One is rank_between's"""
    low, high = low or '', high or ''
    if high and low >= high:
        raise ValueError(f'no rank stands between {low!r} and {high!r}')
    if count <= 0:
        return []
    if count == 1:
        return [rank_between(low, high)]

    def value_of(rank: str, width: int) -> int:
        out = 0
        for char in rank.ljust(width, '0'):
            out = out * BASE + ALPHABET.index(char)
        return out

    def rank_of(value: int, width: int) -> str:
        digit_list = []
        for _ in range(width):
            value, digit = divmod(value, BASE)
            digit_list.append(ALPHABET[digit])
        return ''.join(reversed(digit_list)).rstrip('0')

    width = max(1, len(low), len(high))
    while True:
        value_low = value_of(low, width)
        value_high = value_of(high, width) if high else BASE ** width
        if value_high - value_low >= count + 1:
            step = (value_high - value_low) // (count + 1)
            return [rank_of(value_low + step * (index + 1), width) for index in range(count)]
        width += 1


def rank_move(id_list: List[str], rank_of, moved_id_list: List[str], index: Optional[int] = None) -> dict:
    """things moved to an index of a list kept in rank order: the ranks to write, as few as can be
    (the same rule as rankMove of react-comp-misc's mui/rank.js).

    id_list        the ids as the list stands in rank order: the ranked by rank, then the unranked
    rank_of(id)    its rank now; anything that is not a rank is none
    moved_id_list  the ids moved, in the order they go in; an id not in the list comes from elsewhere
    index          where they go in the list without them (None: the end)

    A moved thing gets a rank between its new neighbours; the unranked things before the place it
    goes to get ranks too, after the last ranked one (they are ordered for the first time); nothing
    else is written. Only two neighbours of the same rank make the whole list ranked anew.
    -> { id: rank } of what changes"""
    moved_set = set(moved_id_list)
    stay_list = [one for one in id_list if one not in moved_set]
    at = len(stay_list) if index is None else max(0, min(index, len(stay_list)))
    order_next = stay_list[:at] + list(moved_id_list) + stay_list[at:]

    def rank_now(one) -> str:
        rank = rank_of(one)
        return rank if rank_is(rank) else ''

    ranked_count = 0
    while ranked_count < len(stay_list) and rank_now(stay_list[ranked_count]):
        ranked_count += 1
    try:
        if at <= ranked_count:
            low = rank_now(stay_list[at - 1]) if at > 0 else ''
            high = rank_now(stay_list[at]) if at < ranked_count else ''
            written_list, rank_list = list(moved_id_list), rank_list_between(low, high, len(moved_id_list))
        else:
            low = rank_now(stay_list[ranked_count - 1]) if ranked_count > 0 else ''
            written_list = stay_list[ranked_count:at] + list(moved_id_list)
            rank_list = rank_list_between(low, '', len(written_list))
    except ValueError:
        written_list, rank_list = order_next, rank_list_between('', '', len(order_next))
    return {one: rank for one, rank in zip(written_list, rank_list) if rank_now(one) != rank}
