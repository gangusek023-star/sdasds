package pl.edytorwideo.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Shows the web editor packed in the APK and gives it access to files and the microphone. */
public final class MainActivity extends Activity {
    /** Domain reserved by Google for content served from an app. It never reaches the network. */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int REQUEST_FILES = 1;
    private static final int REQUEST_MICROPHONE = 2;

    private static final Map<String, String> MIME_TYPES = Map.of(
            "html", "text/html",
            "js", "text/javascript",
            "css", "text/css",
            "svg", "image/svg+xml",
            "wasm", "application/wasm",
            "woff2", "font/woff2",
            "woff", "font/woff",
            "mp3", "audio/mpeg");

    private WebView webView;
    private ValueCallback<Uri[]> pendingFiles;
    private PermissionRequest pendingMicrophone;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        webView.setBackgroundColor(0xFF0B0B0F);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setSupportZoom(false);
        // The system font scale would break the fixed sizes of the timeline.
        settings.setTextZoom(100);
        webView.setWebViewClient(new AssetClient());
        webView.setWebChromeClient(new ChromeClient());
        webView.addJavascriptInterface(new FileBridge(this), "AndroidBridge");
        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        webView.evaluateJavascript(
                "!!(window.handleAndroidBack && window.handleAndroidBack())",
                handled -> {
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
    }

    void setKeepAwake(boolean enabled) {
        runOnUiThread(() -> {
            int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
            if (enabled) getWindow().addFlags(flag);
            else getWindow().clearFlags(flag);
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_FILES || pendingFiles == null) return;
        List<Uri> uris = new ArrayList<>();
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }
        // The page must always get an answer, or its file input stays blocked.
        pendingFiles.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
        pendingFiles = null;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQUEST_MICROPHONE || pendingMicrophone == null) return;
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        answerMicrophone(pendingMicrophone, granted);
        pendingMicrophone = null;
    }

    private static void answerMicrophone(PermissionRequest request, boolean granted) {
        if (granted) request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else request.deny();
    }

    private final class ChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = callback;

            List<String> types = new ArrayList<>();
            boolean anyType = false;
            for (String type : params.getAcceptTypes()) {
                // Subtitle files have no reliable MIME type on Android, so extensions open everything.
                if (type.startsWith(".")) anyType = true;
                else if (type.contains("/")) types.add(type);
            }
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(
                            Intent.EXTRA_ALLOW_MULTIPLE,
                            params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            if (!anyType && !types.isEmpty()) {
                intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            }
            try {
                startActivityForResult(
                        Intent.createChooser(intent, getString(R.string.choose_files)), REQUEST_FILES);
            } catch (ActivityNotFoundException error) {
                pendingFiles = null;
                callback.onReceiveValue(null);
                Toast.makeText(MainActivity.this, R.string.no_file_picker, Toast.LENGTH_LONG).show();
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            String[] resources = request.getResources();
            boolean microphoneOnly = resources.length == 1
                    && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]);
            if (!microphoneOnly || !HOST.equals(request.getOrigin().getHost())) {
                request.deny();
            } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) {
                answerMicrophone(request, true);
            } else {
                pendingMicrophone = request;
                requestPermissions(
                        new String[] {Manifest.permission.RECORD_AUDIO}, REQUEST_MICROPHONE);
            }
        }
    }

    private final class AssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            if (!HOST.equals(url.getHost()) || path == null) return null;
            String extension = path.substring(path.lastIndexOf('.') + 1);
            String mimeType = MIME_TYPES.get(extension);
            Map<String, String> headers =
                    Map.of("Cache-Control", "no-cache", "X-Content-Type-Options", "nosniff");
            try {
                if (mimeType == null) throw new IOException(path);
                boolean isText = mimeType.startsWith("text/") || extension.equals("svg");
                return new WebResourceResponse(
                        mimeType, isText ? "utf-8" : null, 200, "OK", headers,
                        getAssets().open("www" + path));
            } catch (IOException error) {
                return new WebResourceResponse(
                        "text/plain", "utf-8", 404, "Not Found", headers,
                        new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // Only the editor may open in this window, because pages here can use the bridge.
            return !HOST.equals(request.getUrl().getHost());
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Android may kill the page when memory runs out; projects are saved, so start it again.
            recreate();
            return true;
        }
    }
}
