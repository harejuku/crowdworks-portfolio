"""架空の建物（1 階＝パン工房ひだまり、2 階＝そら塾）と木の看板を、Blender で描く。写真は使わない。

  FONT_DIR=<書体のフォルダ> Blender -b -P tatemono.py -- <絵> <出力.png> <大きさの割合> <サンプル数>
    絵 … hiru（昼）・yuu（夕方）・yoru（夜）＝ホームページの最初の画面／soto＝「場所」の節／kanban＝木の看板

座標＝壁の面で、X が右・Y が上・Z が手前（m）。2 階の窓ガラスの左下が原点（地面は Y=-3.9 くらい）。
最初の画面の 3 枚は、窓が page.tsx の光る四角（svg の 2 つの path）にぴったり重なるカメラで描く。
その四角から逆算したカメラの値が CAM（この値と窓の寸法は変えない。ほかの形は自由に変えてよい）。
屋根が右下がりなのは、絵の上の端で軒が切れて見えないようにするため（スマホ・タブレットで見える横の範囲＝x 411〜1603 / 2000）。
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

A = sys.argv[sys.argv.index('--') + 1:]
E, OUT, WARI, SAM = A[0], A[1], float(A[2]), int(A[3])
TOKI = E if E in ('yuu', 'yoru') else 'hiru'
FT = os.environ['FONT_DIR'] + '/'
MARU, KAKU = 'ZenMaruGothic-Black.ttf', 'ZenKakuGothicNew-Bold.ttf'
CAM = {
    'f': 1595.4710679904026,
    'R': [[0.7267794181299463, -0.05499806784979937, -0.6846655314206241],
          [-0.36893840806090883, -0.8720491609823752, -0.3215815788993785],
          [-0.5793756367333539, 0.4863182840103009, -0.6540782813984095]],
    'C': [3.627202574614883, -2.085349710349221, 2.9184901396198737], 'w': 1.64, 'h': 0.5578052523228533,
}
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
random.seed(7)
B = lambda X, Y, Z: Vector((X, -Z, Y))      # 壁の座標 → Blender の座標


def c(h):                                   # 見た目の色（#rrggbb）→ 計算用の色
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in v)


# ---------------------------------------------------------------- 材質
def mat(name, col, rough=.7, metal=0, bump=None, var=0, spec=.3, scale=1.0):
    """bump＝(細かさ, 強さ, 深さ)、var＝色のむら（よごれ・日焼け）"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    p = n['Principled BSDF']
    p.inputs['Base Color'].default_value = (*col, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    p.inputs['Specular IOR Level'].default_value = spec
    geo = n.new('ShaderNodeNewGeometry')
    if var:
        no = n.new('ShaderNodeTexNoise')
        no.inputs['Scale'].default_value = 1.7 * scale
        no.inputs['Detail'].default_value = 8
        no.inputs['Roughness'].default_value = .62
        l.new(geo.outputs['Position'], no.inputs['Vector'])
        mr = n.new('ShaderNodeMapRange')
        for k, v in (('From Min', .3), ('From Max', .7), ('To Min', 1 - var), ('To Max', 1 + var * .5)):
            mr.inputs[k].default_value = v
        l.new(no.outputs['Fac'], mr.inputs['Value'])
        mx = n.new('ShaderNodeVectorMath')
        mx.operation = 'SCALE'
        mx.inputs[0].default_value = col
        l.new(mr.outputs['Result'], mx.inputs['Scale'])
        l.new(mx.outputs['Vector'], p.inputs['Base Color'])
    if bump:
        no = n.new('ShaderNodeTexNoise')
        no.inputs['Scale'].default_value = bump[0]
        no.inputs['Detail'].default_value = 6
        no.inputs['Roughness'].default_value = .6
        l.new(geo.outputs['Position'], no.inputs['Vector'])
        bp = n.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump[1]
        bp.inputs['Distance'].default_value = bump[2]
        l.new(no.outputs['Fac'], bp.inputs['Height'])
        l.new(bp.outputs['Normal'], p.inputs['Normal'])
    return m


def wood(name, a, b, tate=False, rough=.55, s=1.0):
    """木目。a・b の 2 色の間でゆれる。tate＝縦に流れる"""
    m = mat(name, a, rough, spec=.25)
    n, l = m.node_tree.nodes, m.node_tree.links
    p, geo = n['Principled BSDF'], n['Geometry']
    mp = n.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (34 * s, 34 * s, 1.6 * s) if tate else (1.6 * s, 34 * s, 34 * s)
    l.new(geo.outputs['Position'], mp.inputs['Vector'])
    oi = n.new('ShaderNodeObjectInfo')      # 板 1 枚ごとに木目と濃さを変える
    sm = n.new('ShaderNodeVectorMath')
    sm.operation = 'SCALE'
    sm.inputs[0].default_value = (37, 91, 53)
    l.new(oi.outputs['Random'], sm.inputs['Scale'])
    ad = n.new('ShaderNodeVectorMath')
    ad.operation = 'ADD'
    l.new(mp.outputs['Vector'], ad.inputs[0])
    l.new(sm.outputs['Vector'], ad.inputs[1])
    no = n.new('ShaderNodeTexNoise')
    no.inputs['Scale'].default_value = 1
    no.inputs['Detail'].default_value = 5
    no.inputs['Distortion'].default_value = .7
    l.new(ad.outputs['Vector'], no.inputs['Vector'])
    cr = n.new('ShaderNodeValToRGB')
    e = cr.color_ramp.elements
    e[0].position, e[0].color, e[1].position, e[1].color = .32, (*b, 1), .7, (*a, 1)
    l.new(no.outputs['Fac'], cr.inputs['Fac'])
    hv = n.new('ShaderNodeHueSaturation')
    mr = n.new('ShaderNodeMapRange')
    mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = .82, 1.14
    l.new(oi.outputs['Random'], mr.inputs['Value'])
    l.new(mr.outputs['Result'], hv.inputs['Value'])
    l.new(cr.outputs['Color'], hv.inputs['Color'])
    l.new(hv.outputs['Color'], p.inputs['Base Color'])
    bp = n.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = .25
    bp.inputs['Distance'].default_value = .004
    l.new(no.outputs['Fac'], bp.inputs['Height'])
    l.new(bp.outputs['Normal'], p.inputs['Normal'])
    return m


def garasu(name, moto):
    """1 枚の板ガラス＝映り込み（正面で moto、斜めほど強い）＋素通し"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    o, mx = n.new('ShaderNodeOutputMaterial'), n.new('ShaderNodeMixShader')
    t, g = n.new('ShaderNodeBsdfTransparent'), n.new('ShaderNodeBsdfGlossy')
    lw = n.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = .5
    pw = n.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = 5
    l.new(lw.outputs['Facing'], pw.inputs[0])
    mr = n.new('ShaderNodeMapRange')
    mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = moto, 1
    l.new(pw.outputs[0], mr.inputs['Value'])
    t.inputs['Color'].default_value = (.95, .97, .97, 1)
    g.inputs['Roughness'].default_value = .02
    l.new(mr.outputs['Result'], mx.inputs[0])
    l.new(t.outputs[0], mx.inputs[1])
    l.new(g.outputs[0], mx.inputs[2])
    l.new(mx.outputs[0], o.inputs['Surface'])
    return m


def hikaru(name, col, W):
    m = mat(name, (0, 0, 0))
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Emission Color'].default_value = (*col, 1)
    p.inputs['Emission Strength'].default_value = W
    return m


KABE = mat('kabe', c('#e9e0cf'), .92, bump=(95, .35, .006), var=.13, spec=.12)
ITAKABE = wood('itakabe', c('#8d6440'), c('#5f3f27'), tate=True, s=.55)
NOKI = wood('noki', c('#a5784d'), c('#7a5434'), s=.6)
WAKU = mat('waku', c('#2f2a27'), .38, metal=.35, spec=.5)
TOI = mat('toi', c('#4a3b31'), .42, spec=.5)
YANE = mat('yane', c('#3b3734'), .6, spec=.3, var=.1)
ITA = wood('kanban', c('#d3a76e'), c('#b5834c'), rough=.5, s=.5)
JI = mat('ji', c('#3a2a20'), .5, spec=.4)
JIKON = mat('jikon', c('#1d3b63'), .42, metal=.1, spec=.5)
AKA = mat('aka', c('#c30e23'), .45, spec=.4)
SHIRO = mat('shiro', c('#f4efe4'), .75, spec=.2)
MIDORI, KINARI = mat('hiyoke', c('#3f6a58'), .85, spec=.1), mat('hiyoke2', c('#f0e8d8'), .85, spec=.1)
NUNO = mat('curtain', c('#f3eee2'), .95, spec=.05)
GLASS = garasu('glass', {'hiru': .22, 'yuu': .12, 'yoru': .05}[TOKI])
HEYA = mat('heya', c('#efe3cb'), .9, spec=.1)
YUKA = wood('yuka', c('#b98d5c'), c('#96693f'))


# ---------------------------------------------------------------- 形
def oku(me, name, m, bev=0, nameraka=False):
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    me.materials.append(m)
    if nameraka:
        for p in me.polygons:
            p.use_smooth = True
    if bev:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments, b.limit_method = bev, 3, 'ANGLE'
    return o


def men(name, v, f, m, bev=0, nameraka=False, muki=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(*p) for p in v], [], f)
    if muki:                                # 面の向きを外へそろえる
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    me.update()
    return oku(me, name, m, bev, nameraka)


def hako(x0, x1, y0, y1, z0, z1, m, bev=0, name='hako'):
    """箱。y0・y1 は数か、x の関数（ななめの上端・下端）"""
    g = lambda y, x: y(x) if callable(y) else y
    v = [(x, g(y, x), z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    return men(name, v, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], m, bev, muki=True)


def kuda(pts, r, m, name='kuda'):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = '3D', r, 6, True
    s = cu.splines.new('POLY')
    s.points.add(len(pts) - 1)
    for q, p in zip(s.points, pts):
        q.co = (*B(*p), 1)
    o = bpy.data.objects.new(name, cu)
    sc.collection.objects.link(o)
    cu.materials.append(m)
    return o


def moji(t, x, y, z, size, m, font, deru=.02, sp=1.0, align='LEFT', bev=.0015, name='moji'):
    """壁や板から deru だけ浮いた切り文字"""
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body, cu.size, cu.extrude, cu.bevel_depth, cu.space_character, cu.align_x = t, size, deru / 2, bev, sp, align
    cu.font = bpy.data.fonts.load(FT + font, check_existing=True)
    o = bpy.data.objects.new(name, cu)
    sc.collection.objects.link(o)
    cu.materials.append(m)
    o.matrix_world = Matrix.Translation(B(x, y, z + deru / 2)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    return o


def curtain(x0, x1, y0, y1, z, n=46, amp=.028):
    v, f = [], []
    for i in range(n * 4 + 1):
        x = x0 + (x1 - x0) * i / (n * 4)
        zz = z + amp * math.sin(i * 1.1) + amp * .5 * math.sin(i * .43 + 1)
        v += [(x, y0, zz), (x, y1, zz)]
    f = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n * 4)]
    men('curtain', v, f, NUNO, nameraka=True)


# ---------------------------------------------------------------- 光
ATATAKAI = (1, .62, .28)


def sora(ue, shita, tsuyosa, hidari=None):
    """空の明るさ。ue＝真上の色、shita＝地平の色、hidari＝左の地平に足す色（夕焼け）"""
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    bg = n['Background']
    tc, se = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeSeparateXYZ')
    l.new(tc.outputs['Generated'], se.inputs[0])
    cr = n.new('ShaderNodeValToRGB')
    e = cr.color_ramp.elements
    e[0].position, e[0].color = .0, (*[v * .35 for v in shita], 1)
    e[1].position, e[1].color = 1, (*ue, 1)
    e.new(.5).color = (*shita, 1)
    mr = n.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -1
    l.new(se.outputs['Z'], mr.inputs['Value'])
    l.new(mr.outputs['Result'], cr.inputs['Fac'])
    out = cr.outputs['Color']
    if hidari:
        m2 = n.new('ShaderNodeMapRange')
        m2.inputs['From Min'].default_value, m2.inputs['From Max'].default_value = .1, -1
        l.new(se.outputs['X'], m2.inputs['Value'])
        mx = n.new('ShaderNodeMix')
        mx.data_type, mx.blend_type = 'RGBA', 'ADD'
        l.new(m2.outputs['Result'], mx.inputs['Factor'])
        l.new(out, mx.inputs[6])
        mx.inputs[7].default_value = (*hidari, 1)
        out = mx.outputs[2]
    l.new(out, bg.inputs['Color'])
    bg.inputs['Strength'].default_value = tsuyosa


def hikari(kind, W, iro, ichi=None, muki=None, kaku=None, r=.12):
    """kind＝SUN・POINT・SPOT。muki＝光の来る方（SUN）・照らす方（SPOT）。光そのものは写さない"""
    la = bpy.data.lights.new(kind, kind)
    la.energy, la.color = W, iro
    if kind == 'SUN':
        la.angle = math.radians(kaku)
    else:
        la.shadow_soft_size = r
    if kind == 'SPOT':
        la.spot_size, la.spot_blend = math.radians(kaku), .9
    o = bpy.data.objects.new(kind, la)
    sc.collection.objects.link(o)
    if ichi:
        o.location = B(*ichi)
    if muki:
        v = B(*muki)
        o.rotation_euler = (v if kind == 'SUN' else -v).to_track_quat('Z', 'Y').to_euler()
    o.visible_camera = o.visible_glossy = False
    return o


# ---------------------------------------------------------------- 建物
def tatemono():
    XL, XR, YB = -6.0, 2.78, -4.3                     # 本体の壁の左・右・下
    RX0, RX1, OZ = -6.45, 3.04, .40                   # 屋根の左・右・出
    KH, KL = 1.50, .70                                # 屋根の下の面の高さ（左の端・右の端）
    ys = lambda x: KL + (KH - KL) * (RX1 - x) / (RX1 - RX0)
    up = lambda dy: (lambda x: ys(x) + dy)
    T = .16

    # 窓の見える所（光る四角）に、枠の厚み 4cm ぶんを足した内側の寸法
    C, gw, gh, d = CAM['C'], CAM['w'], CAM['h'], .04
    k = (C[2] + d) / C[2]
    yt, xl = C[1] + (gh - C[1]) * k, C[0] - C[0] * k
    mu0, mu1 = .808, C[0] + (.9196 - C[0]) * k        # 真ん中の柱
    ax0, ax1, ay0, ay1 = xl - .055, gw + .055, -.055, yt + .055      # 主な窓の、壁の穴
    bx0, bx1, by0, by1 = -4.75, -3.45, -.35, .58                     # 左の小さい窓の、壁の穴
    kabe = lambda x0, x1, y0, y1: hako(x0, x1, y0, y1, -T - .002, -.012, KABE, name='kabe')
    ue = up(.01)
    for q in ((XL, bx0, YB, ue), (bx0, bx1, by1, ue), (bx0, bx1, YB, by0), (bx1, ax0, YB, ue), (ax0, ax1, ay1, ue), (ax0, ax1, YB, ay0), (ax1, XR, YB, ue)):
        kabe(*q)
    hako(XL, XL + .15, YB, ue, -5, -T, KABE, name='kabeL')
    hako(XR - .15, XR, YB, ue, -5, -T, KABE, name='kabeR')
    hako(XL - .01, XR + .012, -.98, -.94, -.02, .012, TOI, .003, 'mizukiri')

    def mado(x0, x1, y0, y1, nakabashira, futosa=.055):
        for q in ((x0, x1, y0, y0 + futosa), (x0, x1, y1 - futosa, y1), (x0, x0 + futosa, y0, y1), (x1 - futosa, x1, y0, y1)):
            hako(*q, -.075, 0, WAKU, .004, 'waku')
        hako(*nakabashira, y0, y1, -.07, 0, WAKU, .004, 'nakabashira')
        men('glass', [(x0 + .02, y0 + .02, -.044), (x1 - .02, y0 + .02, -.044), (x1 - .02, y1 - .02, -.044), (x0 + .02, y1 - .02, -.044)], [(0, 1, 2, 3)], GLASS)
        t = .022                                      # 外の額縁（薄い鉄の板。上は小さなひさし）
        for q in ((x0 - t, x1 + t, y1, y1 + t, -.02, .10), (x0 - t, x0, y0 - t, y1 + t, -.02, .012), (x1, x1 + t, y0 - t, y1 + t, -.02, .012), (x0 - t - .02, x1 + t + .02, y0 - t, y0, -.02, .02)):
            hako(*q, WAKU, .003, 'gaku')
    mado(ax0, ax1, ay0, ay1, (mu0, mu1))
    mado(bx0, bx1, by0, by1, ((bx0 + bx1) / 2 - .035, (bx0 + bx1) / 2 + .035))
    curtain(bx0 - .05, bx1 + .05, by0 - .1, by1 + .1, -.2)

    # 教室の中（下から見上げるので、見えるのは天井と窓ぎわだけ）
    TJ = .92
    hako(-1.6, 2.6, TJ, TJ + .04, -4.6, -T, HEYA, name='tenjo')
    hako(-1.6, 2.6, -.96, -.92, -4.6, -T, YUKA, name='yuka')
    for q in ((-1.64, -1.6, -4.6, -T), (2.58, 2.62, -4.6, -T), (-1.6, 2.6, -4.64, -4.6)):
        hako(q[0], q[1], -.96, TJ + .04, q[2], q[3], HEYA, name='heya')
    for z in (-.62, -1.35, -2.4, -3.4):               # 天井の梁
        hako(-1.6, 2.6, TJ - .085, TJ, z - .04, z + .04, NOKI, .004, 'hari')
    curtain(1.30, 1.70, -.4, .70, -.24, n=9, amp=.022)
    curtain(-.16, .02, -.4, .70, -.24, n=5, amp=.022)
    hako(-.4, 1.95, .655, .675, -.25, -.23, WAKU, name='rail')

    def kamihikouki(x, y, z, s, a):                   # 天井から下げた紙ひこうき
        P = [(0, 0, .5), (-.32, .06, -.42), (-.05, .05, -.42), (0, -.12, -.42), (.05, .05, -.42), (.32, .06, -.42)]
        ca, sa = math.cos(a), math.sin(a)
        men('hikouki', [(x + s * (p[0] * ca - p[2] * sa), y + s * p[1], z + s * (p[0] * sa + p[2] * ca)) for p in P], [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)], SHIRO)
        kuda([(x, y, z), (x, TJ, z)], .0012, WAKU)
    kamihikouki(.40, .70, -.80, .25, 2.2)
    kamihikouki(1.14, .66, -.62, .2, -2.4)

    # 屋根（右下がり。正面に見えるのは、木の板を張った下の面と、鉄の板のふち）
    n = 6
    for i in range(n):
        z0, z1 = -.02 + (OZ + .02) * i / n, -.02 + (OZ + .02) * (i + 1) / n
        hako(RX0, RX1, ys, up(.02), z0 + .003, z1 - .003, NOKI, .002, 'nokiten')
    hako(RX0, RX1, up(.02), up(.19), -5, OZ, YANE, name='yane')
    hako(RX0 - .03, RX1 + .03, up(-.025), up(.20), OZ, OZ + .03, TOI, .004, 'hafu')
    hako(RX0 - .03, RX0, up(-.025), up(.20), -5, OZ + .03, TOI, .004, 'hafu')
    hako(RX1, RX1 + .03, up(-.025), up(.20), -5, OZ + .03, TOI, .004, 'hafu')
    # 雨どい（低い右の端）と、たてどい
    gx, gy, r, N = RX1 + .105, KL + .13, .068, 14
    v, f = [], []
    for z in (OZ - .02, -5):
        for rr in (r, r - .006):
            v += [(gx + rr * math.cos(math.pi + math.pi * i / N), gy + rr * math.sin(math.pi + math.pi * i / N), z) for i in range(N + 1)]
    M = N + 1
    for i in range(N):
        f += [(i, i + 1, 2 * M + i + 1, 2 * M + i), (M + i, 3 * M + i, 3 * M + i + 1, M + i + 1)]
    men('toi', v, f, TOI, nameraka=True)
    men('toi_futa', v[:M], [tuple(range(M))], TOI)
    kuda([(gx, gy - .04, .2), (gx, gy - .16, .2), (2.62, gy - .52, .075), (2.62, -4.2, .075)], .034, TOI)
    for y in (.08, -.55, -1.25):
        hako(2.575, 2.665, y - .012, y + .012, -.02, .115, TOI, .004, 'kanagu')
    # 換気口
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=.08, location=B(2.12, .33, -.01))
    bpy.context.object.scale = (1, .8, 1)
    bpy.context.object.data.materials.append(SHIRO)
    bpy.ops.object.shade_smooth()
    hako(2.12 - .064, 2.12 + .064, .33 - .058, .33 - .05, 0, .058, WAKU, .002)

    # 右の奥の、板張りの低い棟
    hako(XR, 7.4, YB, -.42, -1.42, -1.37, mat('ita_oku', c('#3a261a'), .9), name='ita_oku')
    x = XR + .02
    while x < 7.3:
        hako(x, x + .112, YB, -.42, -1.36, -1.33 + random.uniform(-.003, .003), ITAKABE, .003, 'ita')
        x += .118
    hako(XR + .01, 7.5, -.42, -.36, -5, -1.15, NOKI, .003)
    hako(XR + .01, 7.5, -.36, -.22, -5, -1.12, TOI, .003)

    # 2 階の壁の切り文字。夕方と夜は、字の裏の灯りが壁に回る
    X0, Y0, S = -2.13, .22, .50
    moji('そら塾', X0, Y0, .045, S, JIKON, MARU, .03, sp=1.05)
    if TOKI != 'hiru':
        o = moji('そら塾', X0, Y0, .024, S, hikaru('ura', (1, .80, .52), {'yuu': 2.6, 'yoru': 1.9}[TOKI]), MARU, .004, sp=1.05, bev=0)
        o.visible_camera = False

    # 1 階の看板（木の板に切り文字）・首の長い灯り・日よけ
    KX0, KX1, KY0, KY1 = -1.75, 2.42, -1.78, -1.22
    hako(KX0, KX1, KY0, KY1, .06, .13, ITA, .006, 'kanban')
    hako(KX0 - .03, KX1 + .03, KY1, KY1 + .025, -.02, .2, WAKU, .003, 'kasa')
    moji('パン工房', -1.52, -1.60, .13, .30, JI, KAKU, .018, sp=1.06)
    moji('ひだまり', -.12, -1.645, .13, .50, JI, MARU, .022, sp=1.03)
    for xx in (-1.0, .35, 1.7):
        kuda([(xx, -1.06, 0), (xx, -1.0, .12), (xx, -.985, .28), (xx, -1.02, .40), (xx, -1.09, .44)], .010, WAKU)
        bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=.075, radius2=.022, depth=.085, location=B(xx, -1.125, .445))
        bpy.context.object.data.materials.append(WAKU)
        bpy.ops.object.shade_smooth_by_angle()
    HX0, HX1, n = -1.9, 2.55, 22
    for i in range(n):
        a, b = HX0 + (HX1 - HX0) * i / n, HX0 + (HX1 - HX0) * (i + 1) / n
        men('hiyoke', [(a, -1.86, .02), (b, -1.86, .02), (b, -2.18, .92), (a, -2.18, .92), (b, -2.34, .925), (a, -2.34, .925)], [(0, 1, 2, 3), (3, 2, 4, 5)], MIDORI if i % 2 == 0 else KINARI)

    # 光
    def kanban_akari(W):
        for xx in (-1.0, .35, 1.7):
            hikari('SPOT', W, (1, .74, .45), (xx, -1.175, .44), (0, -1, -.62), 118, .03)
    if TOKI == 'hiru':
        sora(c('#4c86c9'), c('#dfe9f2'), 1.05)
        hikari('SUN', 3.6, (1, .95, .86), muki=(-.62, .62, .72), kaku=1.2)
        hikari('POINT', 50, (1, .86, .68), (.5, .3, -2.0))
        hikari('POINT', 10, (1, .9, .78), (1.0, .1, -.8))
    elif TOKI == 'yuu':
        sora(c('#5a4f8c'), c('#c98078'), .50, c('#ff9a55'))
        hikari('SUN', .75, (1, .52, .30), muki=(-.9, .16, .34), kaku=6)
        hikari('POINT', 50, ATATAKAI, (.6, .25, -1.7))
        hikari('POINT', 10, ATATAKAI, (1.2, .1, -.8))
        kanban_akari(3)
    else:
        sora(c('#1a2a5c'), c('#33457d'), .34)
        hikari('SUN', .05, (.62, .74, 1), muki=(-.5, .7, .6), kaku=3)
        hikari('POINT', 60, ATATAKAI, (.6, .25, -1.7))
        hikari('POINT', 12, ATATAKAI, (1.2, .1, -.8))
        kanban_akari(5)


# ---------------------------------------------------------------- 木の看板（「考え方」の節の写真の代わり）
def kanban():
    hako(-3, 3, -2.4, 2.4, -.1, 0, KABE, name='kabe')
    ITA2 = wood('ita2', c('#cdb08a'), c('#ab8a62'), rough=.55, s=1.1)
    for i in range(3):                                # 3 枚はぎの板
        hako(-.62, .62, -.40 + .27 * i, -.40 + .27 * i + .268, .035, .075, ITA2, .006, 'ita')
    for x in (-.47, .47):                             # 後ろの桟と、つり金具
        hako(x - .025, x + .025, -.38, .39, .012, .035, WAKU, .003)
        kuda([(x, .39, .045), (x * .9, .62, .045), (0, .93, .03)], .0045, WAKU)
    kuda([(0, .93, 0), (0, .93, .07), (0, .955, .08)], .011, WAKU)
    moji('そら塾', 0, -.275, .075, .40, JIKON, MARU, .016, sp=1.04, align='CENTER')
    n, r, cy = 48, .15, .165                          # 半分の太陽
    v = [(r * math.cos(math.pi * i / n), cy + r * math.sin(math.pi * i / n), z) for z in (.075, .089) for i in range(n + 1)]
    f = [tuple(range(n + 1)), tuple(range(2 * n + 1, n, -1))] + [(i, i + 1, n + 2 + i, n + 1 + i) for i in range(n)] + [(n, 0, n + 1, 2 * n + 1)]
    men('taiyo', v, f, AKA, .002, muki=True)
    # 木もれ日＝写らない所に葉を散らし、影だけを落とす
    HA = mat('ha', c('#4f7a3a'), .6)
    H = Vector((-.55, .62, .56)).normalized()
    a, b = H.cross(Vector((0, 1, 0))).normalized(), None
    b = H.cross(a).normalized()
    for _ in range(190):
        u, w = random.gauss(-.75, .42), random.gauss(-.52, .36)
        p = H * random.uniform(2.6, 3.4) + a * u + b * w
        s, t = random.uniform(.035, .07), random.uniform(0, 6.28)
        e1 = (a * math.cos(t) + b * math.sin(t) + H * random.uniform(-.5, .5)).normalized()
        e2 = H.cross(e1).normalized()
        q = [p - e1 * s, p + e2 * s * .42, p + e1 * s, p - e2 * s * .42]
        o = men('ha', [tuple(x) for x in q], [(0, 1, 2, 3)], HA)
        o.visible_camera = False
    sora(c('#5b8fcb'), c('#e6ecf0'), .75)
    hikari('SUN', 4.2, (1, .92, .78), muki=tuple(H), kaku=.9)


# ---------------------------------------------------------------- カメラと書き出し
def kamera(lens, basho, mi=None, R=None, f=None):
    co = bpy.data.cameras.new('cam')
    co.sensor_width, co.sensor_fit, co.lens, co.clip_start = 36, 'HORIZONTAL', lens, .05
    o = bpy.data.objects.new('cam', co)
    sc.collection.objects.link(o)
    sc.camera = o
    if R:                                             # 右・上・後ろの 3 つの向きから
        M = Matrix((B(*R[0]), -B(*R[1]), -B(*R[2]))).transposed().to_4x4()
        M.translation = B(*basho)
        o.matrix_world = M
    else:
        o.location = B(*basho)
        o.rotation_euler = (B(*mi) - B(*basho)).to_track_quat('-Z', 'Y').to_euler()
    return o


r = sc.render
if E == 'kanban':
    kanban()
    kamera(50, (.72, -.16, 2.62), (.02, .20, .05))
    r.resolution_x, r.resolution_y = 1200, 900
else:
    tatemono()
    if E == 'soto':
        kamera(31, (-3.9, -2.75, 5.0), (.12, -.13, 0))
        r.resolution_x, r.resolution_y = 1600, 1067
    else:
        kamera(CAM['f'] / 2000 * 36, CAM['C'], R=CAM['R'])
        r.resolution_x, r.resolution_y = 2000, 1589
r.engine, r.filepath, r.film_transparent, r.resolution_percentage = 'CYCLES', OUT, True, round(WARI * 100)
r.image_settings.file_format, r.image_settings.color_mode = 'PNG', 'RGBA'
cy = sc.cycles
cy.samples, cy.use_adaptive_sampling, cy.adaptive_threshold, cy.use_denoising = SAM, True, .015, True
cy.max_bounces, cy.transparent_max_bounces, cy.sample_clamp_indirect = 8, 12, 6
try:
    pr = bpy.context.preferences.addons['cycles'].preferences
    pr.compute_device_type = 'METAL'
    pr.get_devices()
    for dv in pr.devices:
        dv.use = dv.type == 'METAL'
    cy.device = 'GPU'
except Exception as e:                                # GPU が無ければ CPU で描く（遅いだけ）
    print('GPU なし', e)
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Medium High Contrast' if TOKI == 'hiru' else 'None'
sc.view_settings.exposure = {'hiru': .15, 'yuu': .2, 'yoru': 0}[TOKI]
bpy.ops.render.render(write_still=True)
