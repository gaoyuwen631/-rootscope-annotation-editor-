"""Run RootScope v4 and export its exact classifier mask for browser review."""
import argparse
import base64
import io
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image


def build_project(raw, mask, annotations, name, source):
    mask = np.asarray(mask)
    raw = np.asarray(raw)
    if (mask.ndim != 2 or not np.issubdtype(mask.dtype, np.integer)
            or mask.min() < 0 or mask.max() > np.iinfo(np.uint32).max
            or mask.size > 12_000_000):
        raise ValueError("Expected a 2D nonnegative integer mask of up to 12 million pixels.")
    if raw.shape[:2] != mask.shape or raw.dtype != np.uint8:
        raise ValueError("Expected RootScope's 8-bit image on the same pixel grid as its mask.")
    ids = set(map(int, np.unique(mask))) - {0}
    annotated = {row["id"] for row in annotations}
    if not ids or ids != annotated or len(annotated) != len(annotations):
        raise ValueError("Mask and predictions must share exactly one row per nonzero cell ID.")
    flat = mask.ravel()
    starts = np.r_[0, np.flatnonzero(flat[1:] != flat[:-1]) + 1]
    lengths = np.diff(np.r_[starts, flat.size])
    runs = np.column_stack((flat[starts], lengths)).ravel().tolist()
    with io.BytesIO() as buffer:
        Image.fromarray(raw).save(buffer, format="PNG")
        png = base64.b64encode(buffer.getvalue()).decode("ascii")
    height, width = mask.shape
    return dict(format="rootscope-review-v1", name=name, source=source, width=width,
                height=height, image="data:image/png;base64," + png, runs=runs,
                annotations=annotations)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tif", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--um-per-px", type=float)
    args = parser.parse_args()
    os.environ["ROOTSCOPE_MODEL_VERSION"] = "v4"

    from unittest.mock import patch
    import tifffile
    from rootscope import predict_tif
    from rootscope import predict

    classify = getattr(predict, "stage_classify_v4", None)
    if classify is None:
        parser.error("This installed RootScope version does not expose stage_classify_v4.")

    captured = {}
    def capture(df_base, masks, img_rgb, *rest, **kwargs):
        captured.update(mask=np.asarray(masks).copy(), raw=np.asarray(img_rgb).copy())
        return classify(df_base, masks, img_rgb, *rest, **kwargs)

    args.out.mkdir(parents=True, exist_ok=True)
    with patch.object(predict, "stage_classify_v4", capture):
        predictions = predict_tif(args.tif, out_dir=args.out, gpu=True,
                                  um_per_px=args.um_per_px)
    if predictions is None or not captured:
        raise RuntimeError("No v4 predictions and matching mask were produced.")
    rows = [
        {"id": int(cell), "type": str(kind)}
        for cell, kind in zip(predictions["cell_id"], predictions["predicted_cell_type"], strict=True)
    ]
    name = args.tif.stem.removesuffix(".aivia")
    project = build_project(captured["raw"], captured["mask"], rows, name,
                            "RootScope v4 · Cellpose-SAM mask · LightGBM predictions")
    mask_path = args.out / f"{name}_instance_mask.tif"
    tifffile.imwrite(mask_path, captured["mask"].astype(np.uint32), photometric="minisblack")
    output = args.out / f"{name}_review.json"
    output.write_text(json.dumps(project, separators=(",", ":")), encoding="utf-8")
    print(f"Exported {len(rows)} matched regions: {output}")


if __name__ == "__main__":
    main()
