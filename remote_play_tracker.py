import ctypes
from ctypes import wintypes
import json
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import pygetwindow as gw

ROOT = Path(__file__).resolve().parent
MAP_IMG_PATH = ROOT / 'public' / 'leonida.jpg'
TEMPLATE_PATH = ROOT / 'player_arrow.png'
BRIDGE_URL = 'http://127.0.0.1:47821/player'


def find_remote_play_window():
    for title in gw.getAllTitles():
        t = (title or '').strip()
        if not t:
            continue
        low = t.lower()
        if 'remote play' in low or 'дистанционное воспроизведение' in low:
            wins = gw.getWindowsWithTitle(t)
            if wins:
                w = wins[0]
                if w.width > 100 and w.height > 100:
                    return w
    return None


def send_player_pos(x: float, y: float):
    payload = json.dumps({'x': round(float(x), 5), 'y': round(float(y), 5)}).encode('utf-8')
    req = urllib.request.Request(
        BRIDGE_URL,
        data=payload,
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=2) as resp:
            resp.read()
    except Exception as e:
        print(f'Ошибка отправки координат: {e}', flush=True)


def load_reference_map():
    if not MAP_IMG_PATH.is_file():
        return None, None, None, None
    img = cv2.imread(str(MAP_IMG_PATH), cv2.IMREAD_GRAYSCALE)
    if img is None:
        return None, None, None, None
    orb = cv2.ORB_create(nfeatures=2500)
    kp, des = orb.detectAndCompute(img, None)
    return img, orb, kp, des


def estimate_map_coords(frame_gray, arrow_tpl, ref_img, orb, ref_kp, ref_des):
    if ref_img is None or orb is None or ref_des is None or arrow_tpl is None or arrow_tpl.size == 0:
        return None
    th, tw = arrow_tpl.shape[:2]
    if frame_gray.shape[0] < th or frame_gray.shape[1] < tw:
        return None
    res = cv2.matchTemplate(frame_gray, arrow_tpl, cv2.TM_CCOEFF_NORMED)
    _, max_val, _, max_loc = cv2.minMaxLoc(res)
    if max_val < 0.68:
        return None
    cx = max_loc[0] + tw / 2.0
    cy = max_loc[1] + th / 2.0
    r = 160
    x1, y1 = max(0, int(cx - r)), max(0, int(cy - r))
    x2, y2 = min(frame_gray.shape[1], int(cx + r)), min(frame_gray.shape[0], int(cy + r))
    patch = frame_gray[y1:y2, x1:x2]
    p_kp, p_des = orb.detectAndCompute(patch, None)
    if p_des is None or len(p_kp) < 8:
        return None
    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    matches = sorted(bf.match(p_des, ref_des), key=lambda m: m.distance)[:25]
    if len(matches) < 8:
        return None
    pts = np.float32([ref_kp[m.trainIdx].pt for m in matches])
    mx, my = np.median(pts[:, 0]), np.median(pts[:, 1])
    return mx / ref_img.shape[1], my / ref_img.shape[0]


def looks_like_map_screen(frame_bgr):
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    mean_val = float(np.mean(gray))
    std_val = float(np.std(gray))
    return std_val > 38.0 and 35.0 < mean_val < 215.0


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ('biSize', wintypes.DWORD),
        ('biWidth', wintypes.LONG),
        ('biHeight', wintypes.LONG),
        ('biPlanes', wintypes.WORD),
        ('biBitCount', wintypes.WORD),
        ('biCompression', wintypes.DWORD),
        ('biSizeImage', wintypes.DWORD),
        ('biXPelsPerMeter', wintypes.LONG),
        ('biYPelsPerMeter', wintypes.LONG),
        ('biClrUsed', wintypes.DWORD),
        ('biClrImportant', wintypes.DWORD),
    ]


def grab_win32(left, top, width, height):
    user32 = ctypes.windll.user32
    gdi32 = ctypes.windll.gdi32
    hdc_screen = user32.GetDC(None)
    if not hdc_screen:
        raise RuntimeError('Нет доступа к DC экрана')
    hdc_mem = gdi32.CreateCompatibleDC(hdc_screen)
    hbmp = gdi32.CreateCompatibleBitmap(hdc_screen, width, height)
    old = gdi32.SelectObject(hdc_mem, hbmp)
    SRCCOPY = 0x00CC0020
    gdi32.BitBlt(hdc_mem, 0, 0, width, height, hdc_screen, left, top, SRCCOPY)

    bmi = BITMAPINFOHEADER()
    bmi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
    bmi.biWidth = width
    bmi.biHeight = -height
    bmi.biPlanes = 1
    bmi.biBitCount = 32
    bmi.biCompression = 0

    buf = ctypes.create_string_buffer(width * height * 4)
    gdi32.GetDIBits(hdc_mem, hbmp, 0, height, buf, ctypes.byref(bmi), 0)

    gdi32.SelectObject(hdc_mem, old)
    gdi32.DeleteObject(hbmp)
    gdi32.DeleteDC(hdc_mem)
    user32.ReleaseDC(None, hdc_screen)

    arr = np.frombuffer(buf, dtype=np.uint8).reshape((height, width, 4))
    return cv2.cvtColor(arr, cv2.COLOR_BGRA2BGR)


def capture_window_frame(left, top, w, h, sct):
    if sct is not None:
        try:
            raw = np.array(sct.grab({'left': left, 'top': top, 'width': w, 'height': h}))
            return cv2.cvtColor(raw, cv2.COLOR_BGRA2BGR)
        except Exception:
            pass
    return grab_win32(left, top, w, h)


def main():
    ref_img, orb, ref_kp, ref_des = load_reference_map()
    arrow_tpl = cv2.imread(str(TEMPLATE_PATH), cv2.IMREAD_GRAYSCALE) if TEMPLATE_PATH.is_file() else None

    sct = None
    try:
        import mss as mss_mod
        sct = mss_mod.mss()
    except Exception as e:
        print(f'Захват через Win32 (mss недоступен: {type(e).__name__})', flush=True)

    map_was_open = False
    print('Трекер активен — ждёт окно PS Remote Play...', flush=True)

    while True:
        try:
            win = find_remote_play_window()
            if not win:
                map_was_open = False
                time.sleep(1.5)
                continue

            left = max(0, int(win.left))
            top = max(0, int(win.top))
            w = max(1, int(win.width))
            h = max(1, int(win.height))

            frame_bgr = capture_window_frame(left, top, w, h, sct)
            frame_gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
            is_map = looks_like_map_screen(frame_bgr)

            if is_map and not map_was_open:
                pos = estimate_map_coords(frame_gray, arrow_tpl, ref_img, orb, ref_kp, ref_des)
                if pos:
                    send_player_pos(pos[0], pos[1])
                    print(f'Карта открыта -> координаты: x={pos[0]:.4f}, y={pos[1]:.4f}', flush=True)
                map_was_open = True
            elif not is_map:
                map_was_open = False

            time.sleep(1.0)
        except Exception as err:
            print(f'Ошибка захвата ({type(err).__name__}): {err}', flush=True)
            time.sleep(2.0)


if __name__ == '__main__':
    try:
        main()
    except Exception as fatal:
        print(f'Критическая ошибка трекера ({type(fatal).__name__}): {fatal}', flush=True)
        while True:
            time.sleep(5.0)
