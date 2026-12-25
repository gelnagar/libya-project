"""Finding the same places on old film and on a reference picture, with a learned matcher (LoFTR). It copes with different eras,
tones and seasons, where corner and edge matching fail on this film (see CLAUDE.md)."""
import numpy as np

_NET = None

def net():
    global _NET
    if _NET is None:
        import kornia.feature as KF, torch
        _NET = KF.LoFTR(pretrained='outdoor').eval(); torch.set_grad_enabled(False)
    return _NET

def loftr(a, b, conf=0.3):
    """Matches between two grey uint8 pictures: (points in a, points in b, confidence)."""
    import torch
    f = lambda i: torch.from_numpy(i[:i.shape[0] // 8 * 8, :i.shape[1] // 8 * 8].astype(np.float32) / 255)[None, None]
    o = net()({'image0': f(a), 'image1': f(b)})
    k = o['confidence'].numpy() > conf
    return o['keypoints0'].numpy()[k], o['keypoints1'].numpy()[k], o['confidence'].numpy()[k]

def agree(p, q, tol, kind='affine'):
    """The matches that one affine (or similarity) map explains to within tol pixels: (matrix, mask) or (None, none)."""
    import cv2
    if len(p) < 6:
        return None, np.zeros(len(p), bool)
    fn, how = (cv2.estimateAffine2D, cv2.USAC_MAGSAC) if kind == 'affine' else (cv2.estimateAffinePartial2D, cv2.RANSAC)
    M, ok = fn(p.astype(np.float64), q.astype(np.float64), method=how, ransacReprojThreshold=tol, maxIters=5000, confidence=.999)
    return (None, np.zeros(len(p), bool)) if M is None else (M, ok.ravel().astype(bool))
