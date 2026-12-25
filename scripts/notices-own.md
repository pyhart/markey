# Third-party notices

This product includes the software below. Each part stays under its own licence.

## Adapted logic

`server/lib/slots.ts` follows the way Cal.com works out free times (https://github.com/calcom/cal.com).

```text
MIT License

Copyright (c) 2020-present Cal.com, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Connectors

The packages named `@activepieces/*` come from https://github.com/activepieces/activepieces, Copyright (c) 2020-2024 Activepieces Inc., used under the MIT (Expat) licence, whose text is the same as the one above. Nothing from the `ee` folders of that project is included.

## Pictures

The picture library uses libvips through sharp. libvips is under LGPL-3.0-or-later and is loaded as a separate library, which you may replace with your own build.

## Icons and typeface

The network logos in `web/public/net` come from Coloured Icons, Copyright (c) 2026 Dheeresh Agarwal, under the MIT licence, whose text is the same as the one above. The logos themselves are trademarks of their owners and are only used to name each network.

The typeface is Urbanist, Copyright 2021 The Urbanist Project Authors (https://github.com/coreyhu/Urbanist), under the SIL Open Font License 1.1.

The line icons in `web/public/i`, the drawings in `web/public/art` and the payment code in `server/lib/gateways.ts` come from the owner's own projects Aurum and Clipy.

## Programs that run beside the app

FFmpeg makes the videos. It is installed separately, is started as its own program and is not part of this product. ComfyUI and Piper are used the same way, only when you connect them.
