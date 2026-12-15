"""Capture phone-free images and empty YOLO labels. Never capture while a phone is visible."""
import argparse
import time
from datetime import datetime
from pathlib import Path
import cv2

CATEGORIES = {
    ord('1'): 'mouse', ord('2'): 'wallet', ord('3'): 'remote',
    ord('4'): 'power_bank', ord('5'): 'bottle', ord('6'): 'hand_near_face',
    ord('7'): 'normal_no_phone',
}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('--split', choices=['train', 'holdout'], required=True)
    p.add_argument('--camera', type=int, default=0)
    p.add_argument('--interval', type=float, default=2.0)
    p.add_argument('--max-auto', type=int, default=30, help='Stop automatic capture after this many images per category/session')
    args = p.parse_args()
    if args.interval < 1 or args.max_auto < 1:
        p.error('interval must be >= 1 and max-auto >= 1')
    session = datetime.now().strftime('%Y%m%d_%H%M%S_%f')
    root = args.output / args.split
    images, labels = root / 'images', root / 'labels'
    images.mkdir(parents=True, exist_ok=True)
    labels.mkdir(parents=True, exist_ok=True)
    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        cap.release()
        raise SystemExit('Cannot open webcam. Close other webcam apps and retry.')
    category = 'mouse'
    counts = {c: 0 for c in CATEGORIES.values()}
    auto = False
    last = 0.0
    def save(frame):
        nonlocal last
        name = f'{args.split}_{session}_{category}_{counts[category]+1:04d}'
        img = images / (name + '.jpg')
        label = labels / (name + '.txt')
        if not cv2.imwrite(str(img), frame):
            print('Image save failed:', img)
            return
        try:
            label.touch(exist_ok=False)
        except Exception:
            img.unlink(missing_ok=True)
            raise
        counts[category] += 1
        last = time.monotonic()
        print(f'SAVED {name}', flush=True)
    print('NO PHONES anywhere in frame! 1 mouse | 2 wallet | 3 remote | 4 power bank | 5 bottle | 6 hand near face | 7 normal')
    print('S = save one | A = toggle auto | Q = quit. Category change pauses auto.')
    print('Output:', root, '| session:', session, flush=True)
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print('Webcam frame unavailable.')
                break
            if auto and time.monotonic() - last >= args.interval:
                save(frame)
                if counts[category] >= args.max_auto:
                    auto = False
            preview = frame.copy()
            cv2.rectangle(preview, (0, 0), (preview.shape[1], 80), (20, 20, 20), -1)
            cv2.putText(preview, f'{args.split} | {category} | {counts[category]} | auto: {"ON" if auto else "OFF"}', (8, 25), cv2.FONT_HERSHEY_SIMPLEX, .55, (0, 255, 255), 1, cv2.LINE_AA)
            cv2.putText(preview, '1-7 category | S save | A auto | Q quit', (8, 51), cv2.FONT_HERSHEY_SIMPLEX, .5, (255, 255, 255), 1, cv2.LINE_AA)
            cv2.imshow('Phone V2 - Negative capture (NO PHONE)', preview)
            k = cv2.waitKey(1) & 0xff
            if k in (ord('q'), 27): break
            if k in CATEGORIES:
                category = CATEGORIES[k]
                auto = False
            elif k == ord('s'):
                save(frame)
            elif k == ord('a'):
                auto = not auto if counts[category] < args.max_auto else False
                last = time.monotonic()
    finally:
        cap.release()
        cv2.destroyAllWindows()
    print('Saved this session:', sum(counts.values()), counts)
    print('Review the raw images; remove any image containing a phone AND its matching label.')

if __name__ == '__main__':
    main()
