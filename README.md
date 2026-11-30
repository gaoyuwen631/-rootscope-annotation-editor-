# RootScope Annotation Editor

A static browser editor for reviewing RootScope v4 cell-type predictions.
The bundled example is synthetic. Project JSONs opened in the editor are
read locally by the browser.

## Deploy on GitHub Pages

Copy the contents of this directory into the root of your repository.
In Settings → Pages, choose Deploy from a branch, then main and /(root).
Open the published URL shown in Settings → Pages.

The same directory can be served by another static web host. For a local
preview, run `python -m http.server 8000` from this directory and open
`http://localhost:8000/`.

## Prepare a review project

See [ARC setup](setup.txt). The [exporter](tools/export_rootscope_review.py)
runs inside an existing RootScope v4 environment. It saves a review JSON
containing the image, instance mask and cell types from the same run.
Use Open project to select that JSON. Download the reviewed CSV after editing.
The CSV keeps the original label and reviewed label for each cell ID.
