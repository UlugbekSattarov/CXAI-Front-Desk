package com.cxai.frontdesk;

import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;

/**
 * Turns a landscape badge picture into a Brother QL raster job for 62 mm
 * continuous labels (QL-800 series: 720-pin head, 696 printable dots,
 * 12-dot margin each side, 300 dpi). Supports black-only rolls and
 * black/red rolls (DK-22251).
 */
final class BrotherRaster {
    private static final int HEAD_DOTS = 720;
    private static final int PRINTABLE = 696;
    private static final int OFFSET = 12;
    private static final int ROW_BYTES = HEAD_DOTS / 8; // 90

    private BrotherRaster() {}

    static byte[] build(Bitmap landscape, boolean twoColour) {
        // The badge's short side runs across the print head.
        int lines = Math.round(landscape.getWidth() * (PRINTABLE / (float) landscape.getHeight()));
        Bitmap img = Bitmap.createScaledBitmap(landscape, lines, PRINTABLE, true);
        int w = img.getWidth();
        int h = img.getHeight();
        int[] px = new int[w * h];
        img.getPixels(px, 0, w, 0, 0, w, h);

        boolean[] red = new boolean[w * h];
        float[] lum = new float[w * h];
        for (int i = 0; i < px.length; i++) {
            int c = px[i];
            int a = (c >>> 24) & 0xff;
            int r = (c >> 16) & 0xff, g = (c >> 8) & 0xff, b = c & 0xff;
            if (a < 128) { lum[i] = 255; continue; }
            if (twoColour && r > 140 && r - g > 60 && r - b > 60) { red[i] = true; lum[i] = 255; continue; }
            lum[i] = 0.299f * r + 0.587f * g + 0.114f * b;
        }
        boolean[] black = dither(lum, w, h);

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        write(out, 0x1B, 0x69, 0x61, 0x01);                     // raster mode (QL-800 series wants it first too)
        out.write(new byte[200], 0, 200);                       // invalidate
        write(out, 0x1B, 0x40);                                 // initialise
        write(out, 0x1B, 0x69, 0x61, 0x01);                     // raster mode
        write(out, 0x1B, 0x69, 0x7A, 0xCE, 0x0A, 62, 0,         // print info: continuous 62 mm, high quality
                w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, (w >> 24) & 0xff, 0, 0);
        write(out, 0x1B, 0x69, 0x4D, 0x40);                     // autocut on
        write(out, 0x1B, 0x69, 0x41, 0x01);                     // cut every label
        write(out, 0x1B, 0x69, 0x4B, twoColour ? 0x09 : 0x08);  // cut at end (+ two colour)
        write(out, 0x1B, 0x69, 0x64, 35, 0);                    // feed margin
        write(out, 0x4D, 0x00);                                 // no compression

        // One raster line per badge column. Dot d across the head comes from
        // badge row (h - 1 - d); rows are mirrored as the QL head expects.
        for (int x = 0; x < w; x++) {
            byte[] k = new byte[ROW_BYTES];
            byte[] rd = new byte[ROW_BYTES];
            for (int d = 0; d < PRINTABLE; d++) {
                int i = (h - 1 - d) * w + x;
                int bit = HEAD_DOTS - 1 - (OFFSET + d);
                if (black[i]) k[bit >> 3] |= (byte) (0x80 >> (bit & 7));
                else if (red[i]) rd[bit >> 3] |= (byte) (0x80 >> (bit & 7));
            }
            if (twoColour) {
                write(out, 0x77, 0x01, ROW_BYTES); out.write(k, 0, ROW_BYTES);
                write(out, 0x77, 0x02, ROW_BYTES); out.write(rd, 0, ROW_BYTES);
            } else {
                write(out, 0x67, 0x00, ROW_BYTES); out.write(k, 0, ROW_BYTES);
            }
        }
        write(out, 0x1A);                                       // print and cut
        if (img != landscape) img.recycle();
        return out.toByteArray();
    }

    // Floyd–Steinberg, so photos come out as fine dots instead of blobs.
    private static boolean[] dither(float[] lum, int w, int h) {
        boolean[] on = new boolean[w * h];
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int i = y * w + x;
                float old = lum[i];
                float nu = old < 128 ? 0 : 255;
                on[i] = nu == 0;
                float err = old - nu;
                if (x + 1 < w) lum[i + 1] += err * 7 / 16;
                if (y + 1 < h) {
                    if (x > 0) lum[i + w - 1] += err * 3 / 16;
                    lum[i + w] += err * 5 / 16;
                    if (x + 1 < w) lum[i + w + 1] += err * 1 / 16;
                }
            }
        }
        return on;
    }

    private static void write(ByteArrayOutputStream out, int... bytes) {
        for (int b : bytes) out.write(b & 0xff);
    }
}
