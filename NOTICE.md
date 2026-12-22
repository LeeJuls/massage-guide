# Third-party notices

## 3D anatomy model (`public/models/`)
Adapted from **Z-Anatomy, the libre 3D atlas of anatomy** (Gauthier Kervyn and contributors), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Source: https://github.com/Z-Anatomy/Models-of-human-anatomy

Z-Anatomy is based on **BodyParts3D**, © The Database Center for Life Science, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Changes:
- selected muscles, bones and body-surface regions; muscles joined by muscle and side and renamed
- muscles smoothed, very slightly inflated and kept inside the body surface
- body surface rebuilt into a plain faceless mannequin (face, ears, hair, nails, nipples and genital and anal regions removed); its depth follows the muscles, soft grooves mark their borders, and it is divided into one piece per muscle, with the muscle volumes tucked underneath
- simplified, quantized and compressed

The adapted model (`public/models/body.glb` and `body.manifest.json`) is distributed under CC BY-SA 4.0. The source authors do not endorse this project.

The hand and arm (`public/models/hand.glb`) are not part of Z-Anatomy. They were computed for this project by `tools/model/hand.ts` and contain no third-party material.
