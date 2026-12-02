"""Monoline capitals in the lettering of depictio's wordmark, as hand-coded geometry.

How it was measured: depictio's wordmark was rendered at a cap height of 130 px and its letters
were measured on that raster: stem and bar weight 25.3 px (the I, E and P stems), convex corner
radius about 4.5 px, round letters overshoot the cap line by 1.3 px, O outer 131.5 x 132.6 px and
inner 80.7 x 82.2 px (slightly squarish, hence the superellipse exponent 2.1), the P bowl
(centre 61.4, 43.9; outer radius 44.0; inner 18.65). Each letter is then built from boxes and
superellipse rings (shapely), and every convex corner is rounded with a morphological opening.
Units: the flat cap height is 130, y points down. Spectio's variant "open" (S, P open like
depictio's D) is built in tools/brand/logo.py.

Needs shapely: uv run --no-project --with shapely python3 tools/brand/logo.py
"""
import math
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

W = 25.3          # stem / bar weight (measured 25.3 on depictio's I, E, P stems)
R = 4.5           # corner radius of every convex corner (measured ~4.5)
OV = 1.3          # overshoot of round letters, top and bottom
MID = 65.0        # optical middle (E's middle bar is centred here)

def se(cx, cy, a, b, n, N=720):
    """superellipse polygon"""
    pts = []
    for k in range(N):
        t = 2 * math.pi * k / N
        c, s = math.cos(t), math.sin(t)
        pts.append((cx + a * math.copysign(abs(c) ** (2 / n), c),
                    cy + b * math.copysign(abs(s) ** (2 / n), s)))
    return Polygon(pts)

def ring(cx, cy, ao, bo, no, ai, bi, ni):
    return se(cx, cy, ao, bo, no).difference(se(cx, cy, ai, bi, ni))

BIG = 1000
def right_of(x): return box(x, -BIG, BIG, BIG)
def left_of(x): return box(-BIG, -BIG, x, BIG)
def above(y): return box(-BIG, -BIG, BIG, y)
def below(y): return box(-BIG, y, BIG, BIG)

def finish(g):
    """round every convex corner with radius R (morphological opening)"""
    return g.buffer(-R, join_style=1, quad_segs=32).buffer(R, join_style=1, quad_segs=32)

# ---- O (outer 131.5 x 132.6, inner 80.7 x 82.2; slightly squarish) ----
O_A, O_B, O_N = 65.75, 65 + OV, 2.12
OI_A, OI_B, OI_N = 40.35, 41.1, 2.2
def O():
    return finish(ring(O_A, MID, O_A, O_B, O_N, OI_A, OI_B, OI_N)), 2 * O_A

def D():
    cx = 117 - O_A
    bowl = ring(cx, MID, O_A, O_B, O_N, OI_A, OI_B, OI_N).intersection(right_of(cx))
    top = box(0, MID - O_B, cx, MID - OI_B)
    bot = box(0, MID + OI_B, cx, MID + O_B)
    return finish(unary_union([bowl, top, bot])), 117

def E():
    g = unary_union([box(0, 0, W, 130), box(0, 0, 99, 24.9), box(0, 52.4, 91, 77.6), box(0, 104.9, 99, 130)])
    return finish(g), 99

def I():
    return finish(box(0, 0, W, 130)), W

def T():
    return finish(unary_union([box(0, 0, 108, 24.8), box(42, 0, 42 + W, 130)])), 108

# ---- C: left half of the O; right half slightly narrower; horizontal-cut terminals ----
C_CUT = 17.8
def C(ao_r=58.5, ai_r=36.0, n_r=2.2):
    cx = O_A
    left = ring(cx, MID, O_A, O_B, O_N, OI_A, OI_B, OI_N).intersection(left_of(cx))
    right = ring(cx, MID, ao_r, O_B, n_r, ai_r, OI_B, OI_N).intersection(right_of(cx))
    g = unary_union([left, right]).difference(box(cx, MID - C_CUT, BIG, MID + C_CUT))
    return finish(g), cx + ao_r

# ---- P: bowl measured on depictio's P ----
P_CX, P_CY, P_RO, P_RI, P_N = 61.4, 43.9, 44.0, 18.65, 2.1
def p_bowl(x0):
    """the bowl as a small open D: top bar + half ring + middle bar, starting at x0"""
    half = ring(P_CX, P_CY, P_RO, P_RO, P_N, P_RI, P_RI, 2.2).intersection(right_of(P_CX))
    top = box(x0, P_CY - P_RO, P_CX, P_CY - P_RI)
    mid = box(x0, P_CY + P_RI, P_CX, P_CY + P_RO)
    return unary_union([half, top, mid])

def P_closed():   # depictio's own P
    return finish(unary_union([box(0, 0, W, 130), p_bowl(0)])), P_CX + P_RO

def P_open():     # stem only below the bowl: the bowl is open on the left like depictio's D
    return finish(unary_union([box(0, P_CY + P_RI, W, 130), p_bowl(0)])), P_CX + P_RO

def P_stencil(gap=9.0):  # full stem, bowl detached from it by a gap
    return finish(unary_union([box(0, 0, W, 130), p_bowl(W + gap)])), P_CX + P_RO

# ---- S, round: two stacked superellipse rings meeting tangentially at the spine ----
def S_round(wid=104.0, top_shrink=4.0, n=2.12, cut_u=12.0, cut_l=12.0, term_pull=0.0):
    yt, yb = MID - O_B, MID + O_B           # -1.3 .. 131.3
    sm_t, sm_b = MID - W / 2, MID + W / 2   # spine
    # upper ring: outer from yt to sm_b, inner from yt+W to sm_t
    ub_o = (sm_b - yt) / 2; ucy = yt + ub_o; ub_i = ub_o - W
    ua_o = (wid - top_shrink) / 2; ucx = wid / 2; ua_i = ua_o - W
    lb_o = (yb - sm_t) / 2; lcy = sm_t + lb_o; lb_i = lb_o - W
    la_o = wid / 2; lcx = wid / 2; la_i = la_o - W
    up = ring(ucx, ucy, ua_o, ub_o, n, ua_i, ub_i, n)
    lo = ring(lcx, lcy, la_o, lb_o, n, la_i, lb_i, n)
    # upper ring keeps: left half, top-right quarter down to the cut (terminal)
    up_keep = unary_union([left_of(ucx), box(ucx, -BIG, BIG, ucy - cut_u)])
    lo_keep = unary_union([right_of(lcx), box(-BIG, lcy + cut_l, lcx, BIG)])
    g = unary_union([up.intersection(up_keep), lo.intersection(lo_keep)])
    return finish(g), wid

# ---- S, bars: an open D mirrored on top of an open D (straight bars, round bowls) ----
def S_bars(wid=100.0):
    yt, yb = MID - O_B, MID + O_B
    sm_t, sm_b = MID - W / 2, MID + W / 2
    b_o = (sm_b - yt) / 2; b_i = b_o - W
    a_o = b_o; a_i = b_i
    ucx, ucy = a_o, yt + b_o
    lcx, lcy = wid - a_o, sm_t + b_o
    up = ring(ucx, ucy, a_o, b_o, P_N, a_i, b_i, 2.2).intersection(left_of(ucx))
    lo = ring(lcx, lcy, a_o, b_o, P_N, a_i, b_i, 2.2).intersection(right_of(lcx))
    top = box(ucx, yt, wid, yt + W)
    spine = box(ucx, sm_t, lcx, sm_b)
    bot = box(0, yb - W, lcx, yb)
    return finish(unary_union([up, lo, top, spine, bot])), wid

def to_path(g, dx=0.0, dy=0.0, tol=0.03):
    g = g.simplify(tol)
    polys = [g] if g.geom_type == "Polygon" else list(g.geoms)
    out = []
    for p in polys:
        for r in [p.exterior, *p.interiors]:
            cs = list(r.coords)[:-1]
            out.append("M" + "L".join(f"{x + dx:.2f} {y + dy:.2f}" for x, y in cs) + "Z")
    return "".join(out)

def place(seq):
    """seq: list of (geom, width, gap_after). returns list of translated geoms and total width"""
    from shapely.affinity import translate
    x, out = 0.0, []
    for g, w, gap in seq:
        out.append(translate(g, x, 0)); x += w + gap
    return out, x - seq[-1][2]

def P_hook(gap=9.0):  # full stem joined to the top bar; the middle bar stops short of the stem
    half = ring(P_CX, P_CY, P_RO, P_RO, P_N, P_RI, P_RI, 2.2).intersection(right_of(P_CX))
    top = box(0, P_CY - P_RO, P_CX, P_CY - P_RI)
    mid = box(W + gap, P_CY + P_RI, P_CX, P_CY + P_RO)
    return finish(unary_union([box(0, 0, W, 130), half, top, mid])), P_CX + P_RO
