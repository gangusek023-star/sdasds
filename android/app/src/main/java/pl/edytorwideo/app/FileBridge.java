package pl.edytorwideo.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import java.io.IOException;
import java.io.OutputStream;

/** Lets the page save finished files to the gallery or Downloads. Called on a WebView thread. */
final class FileBridge {
    private static final String TAG = "FileBridge";

    private final MainActivity activity;
    private final ContentResolver resolver;
    private Uri target;
    private OutputStream output;

    FileBridge(MainActivity activity) {
        this.activity = activity;
        this.resolver = activity.getContentResolver();
    }

    @JavascriptInterface
    public synchronized boolean beginFile(String name, String mimeType) {
        cancelFile();
        boolean isVideo = mimeType.startsWith("video/");
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, isVideo ? "Movies/Edytor wideo" : "Download");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        try {
            target = resolver.insert(
                    isVideo
                            ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                            : MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values);
            if (target != null) output = resolver.openOutputStream(target);
            if (output != null) return true;
        } catch (IOException | RuntimeException error) {
            Log.e(TAG, "Cannot create file", error);
        }
        cancelFile();
        return false;
    }

    @JavascriptInterface
    public synchronized boolean appendFile(String data) {
        if (output == null) return false;
        try {
            output.write(Base64.decode(data, Base64.DEFAULT));
            return true;
        } catch (IOException | IllegalArgumentException error) {
            Log.e(TAG, "Cannot write file", error);
            return false;
        }
    }

    @JavascriptInterface
    public synchronized String finishFile() {
        if (output == null || target == null) return "";
        try {
            output.close();
            output = null;
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(target, values, null, null);
            String uri = target.toString();
            target = null;
            return uri;
        } catch (IOException | RuntimeException error) {
            Log.e(TAG, "Cannot finish file", error);
            cancelFile();
            return "";
        }
    }

    @JavascriptInterface
    public synchronized void cancelFile() {
        try {
            if (output != null) output.close();
        } catch (IOException error) {
            Log.w(TAG, "Cannot close file", error);
        }
        output = null;
        if (target != null) resolver.delete(target, null, null);
        target = null;
    }

    @JavascriptInterface
    public void shareFile(String uri, String mimeType) {
        Uri file = Uri.parse(uri);
        // Only files from the shared media store, never anything private to the app.
        if (!"content".equals(file.getScheme()) || !MediaStore.AUTHORITY.equals(file.getAuthority())) return;
        Intent intent = new Intent(Intent.ACTION_SEND)
                .setType(mimeType)
                .putExtra(Intent.EXTRA_STREAM, file)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.runOnUiThread(() ->
                activity.startActivity(Intent.createChooser(intent, activity.getString(R.string.share_file))));
    }

    @JavascriptInterface
    public void setKeepAwake(boolean enabled) {
        activity.setKeepAwake(enabled);
    }
}
