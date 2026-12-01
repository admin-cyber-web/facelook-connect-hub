package com.flicks.hub;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Downloads post media into private cache storage and sends it as a
 * FileProvider URI together with the caption in one native share intent.
 *
 * Video posts store a Bunny Stream HLS playlist (…/{videoId}/playlist.m3u8),
 * which is not a shareable file. The bridge therefore expands that URL into
 * the CDN's MP4 renditions, downloads the first one that works, verifies the
 * bytes really are media, and only then attaches it. Every failure carries the
 * underlying HTTP/IO reason to the web app instead of a generic message.
 */
public final class AndroidShareBridge {
    private static final long MAX_MEDIA_BYTES = 150L * 1024L * 1024L;
    private static final int CONNECT_TIMEOUT_MS = 20000;
    private static final int READ_TIMEOUT_MS = 60000;

    /** Bunny Stream pull zone used when only an embed/player URL is stored. */
    private static final String DEFAULT_STREAM_CDN = "https://vz-7117c555-c5c.b-cdn.net";

    /** A real browser UA: some CDNs reject unknown native clients. */
    private static final String BROWSER_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/120.0.0.0 Mobile Safari/537.36";

    /** Referers tried in order — pull zones with hotlink protection reject referer-less requests. */
    private static final String[] MEDIA_REFERERS = {
            "https://localhost/",
            "https://flicksindia.online/",
    };

    /** Bunny Stream MP4 fallbacks, best quality first. */
    private static final String[] VIDEO_FALLBACK_PATHS = {
            "play_1080p.mp4",
            "play_720p.mp4",
            "play_480p.mp4",
            "play_360p.mp4",
            "play_240p.mp4",
            "original",
    };

    private static final Pattern BUNNY_PLAYLIST = Pattern.compile(
            "^(https?://[^/]+)/([A-Za-z0-9\\-]{6,})/playlist\\.m3u8$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern BUNNY_MP4 = Pattern.compile(
            "^(https?://[^/]+)/([A-Za-z0-9\\-]{6,})/(?:play_\\d+p\\.mp4|original)$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern BUNNY_EMBED = Pattern.compile(
            "^https?://(?:iframe|player)\\.mediadelivery\\.net/(?:embed/)?\\d+/([A-Za-z0-9\\-]{6,})",
            Pattern.CASE_INSENSITIVE);

    private final Activity activity;
    private final WebView webView;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    public AndroidShareBridge(Activity activity) {
        this(activity, null);
    }

    public AndroidShareBridge(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public boolean shareMedia(final String caption, final String mediaUrl, final String mediaType) {
        if (TextUtils.isEmpty(mediaUrl)) {
            return false;
        }
        final String safeCaption = caption == null ? "" : caption;
        final String safeType = mediaType == null ? "" : mediaType;
        final String sourceUrl = mediaUrl.trim();
        executor.execute(() -> shareDownloadedMedia(safeCaption, sourceUrl, safeType, null));
        return true;
    }

    @JavascriptInterface
    public boolean shareText(final String title, final String caption, final String url) {
        String body = caption == null ? "" : caption;
        if (!TextUtils.isEmpty(url) && !body.contains(url)) {
            body = body.isEmpty() ? url : body + "\n\n" + url;
        }
        final String finalBody = body;
        final String chooserTitle = TextUtils.isEmpty(title) ? "Share Flicks post" : title;
        activity.runOnUiThread(() -> {
            try {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("text/plain");
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, chooserTitle);
                sendIntent.putExtra(Intent.EXTRA_TEXT, finalBody);
                activity.startActivity(Intent.createChooser(sendIntent, chooserTitle));
            } catch (ActivityNotFoundException error) {
                showToast("No compatible sharing app is installed.");
            } catch (Exception error) {
                showToast("Couldn't open the share sheet. Please try again.");
            }
        });
        return true;
    }

    @JavascriptInterface
    public boolean shareToPlatform(
            final String platform,
            final String caption,
            final String mediaUrl,
            final String mediaType
    ) {
        final String targetPackage = packageForPlatform(platform);
        if (targetPackage == null) return false;

        if (TextUtils.isEmpty(mediaUrl)) {
            activity.runOnUiThread(() -> launchTextIntent(caption, targetPackage));
            return true;
        }

        final String safeCaption = caption == null ? "" : caption;
        final String safeType = mediaType == null ? "" : mediaType;
        final String sourceUrl = mediaUrl.trim();
        executor.execute(() -> shareDownloadedMedia(safeCaption, sourceUrl, safeType, targetPackage));
        return true;
    }

    private String packageForPlatform(String platform) {
        if (platform == null) return null;
        switch (platform.toLowerCase()) {
            case "whatsapp": return "com.whatsapp";
            case "messenger": return "com.facebook.orca";
            case "facebook": return "com.facebook.katana";
            case "instagram": return "com.instagram.android";
            case "twitter": return "com.twitter.android";
            case "telegram": return "org.telegram.messenger";
            default: return null;
        }
    }

    private void launchTextIntent(String caption, String targetPackage) {
        try {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            String text = caption == null ? "" : caption;
            String subject = text.split("\\R", 2)[0].trim();
            if (!TextUtils.isEmpty(subject)) {
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, subject);
            }
            sendIntent.putExtra(Intent.EXTRA_TEXT, text);
            if (TextUtils.isEmpty(targetPackage)) {
                activity.startActivity(
                        Intent.createChooser(sendIntent, "Share Flicks post")
                );
            } else {
                sendIntent.setPackage(targetPackage);
                activity.startActivity(sendIntent);
            }
        } catch (ActivityNotFoundException error) {
            showToast("That app is not installed.");
        } catch (Exception error) {
            showToast("Couldn't open that app. Please try again.");
        }
    }

    /**
     * Download the post media and hand it to the share sheet. Video posts are
     * expanded from their HLS/embed URL into the CDN's MP4 renditions, because
     * a playlist manifest can never be attached as a video file.
     */
    private void shareDownloadedMedia(
            String caption,
            String mediaUrl,
            String mediaType,
            String targetPackage
    ) {
        final boolean wantsVideo = isVideoRequest(mediaUrl, mediaType);
        final List<String> candidates = buildMediaCandidates(mediaUrl, wantsVideo);
        String lastReason = "the post has no downloadable media URL";

        if (candidates.isEmpty()) {
            reportShareFailure(caption, targetPackage, lastReason, mediaUrl);
            return;
        }

        for (String candidate : candidates) {
            for (String referer : MEDIA_REFERERS) {
                DownloadedMedia downloaded;
                try {
                    downloaded = download(candidate, referer, wantsVideo);
                } catch (Exception error) {
                    lastReason = describe(error);
                    continue;
                }
                final DownloadedMedia mediaForShare = downloaded;
                activity.runOnUiThread(
                        () -> launchShareIntent(caption, mediaForShare, targetPackage, mediaUrl));
                return;
            }
        }

        reportShareFailure(caption, targetPackage, lastReason, mediaUrl);
    }

    private DownloadedMedia download(String mediaUrl, String referer, boolean wantsVideo) throws IOException {
        URL url = new URL(mediaUrl);
        String scheme = url.getProtocol();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            throw new IOException("unsupported media URL scheme (" + scheme + ")");
        }

        HttpURLConnection connection = null;
        File tempFile = null;
        try {
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestProperty("User-Agent", BROWSER_USER_AGENT);
            connection.setRequestProperty(
                    "Accept",
                    wantsVideo ? "video/*,*/*;q=0.8" : "image/*,video/*,*/*;q=0.8");
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (!TextUtils.isEmpty(referer)) {
                connection.setRequestProperty("Referer", referer);
                connection.setRequestProperty("Origin", referer.replaceAll("/+$", ""));
            }

            int responseCode = connection.getResponseCode();
            if (responseCode < 200 || responseCode >= 300) {
                throw new IOException("HTTP " + responseCode + " for " + shortUrl(mediaUrl));
            }
            long contentLength = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? connection.getContentLengthLong()
                    : connection.getContentLength();
            if (contentLength > MAX_MEDIA_BYTES) {
                throw new IOException("media file is larger than 150 MB");
            }

            String mimeType = resolveMimeType(connection.getContentType(), mediaUrl, wantsVideo);
            if (wantsVideo && !mimeType.startsWith("video/")) {
                throw new IOException(
                        "the URL returned " + mimeType + ", not a video, for " + shortUrl(mediaUrl));
            }
            String extension = extensionFor(mimeType, mediaUrl);
            tempFile = File.createTempFile("flicks-share-", extension, activity.getCacheDir());

            long bytesWritten = 0;
            boolean headerChecked = false;
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(tempFile)) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (!headerChecked) {
                        headerChecked = true;
                        if (looksLikeHlsManifest(buffer, count)) {
                            throw new IOException(
                                    "the post stores an HLS playlist, not a video file");
                        }
                    }
                    bytesWritten += count;
                    if (bytesWritten > MAX_MEDIA_BYTES) {
                        throw new IOException("media file is larger than 150 MB");
                    }
                    output.write(buffer, 0, count);
                }
            }
            if (bytesWritten == 0) {
                throw new IOException("media file was empty");
            }

            File result = tempFile;
            tempFile = null;
            return new DownloadedMedia(result, mimeType);
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
            if (tempFile != null) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
        }
    }

    /** Ordered list of URLs worth trying for this post media. */
    private List<String> buildMediaCandidates(String mediaUrl, boolean wantsVideo) {
        Set<String> candidates = new LinkedHashSet<>();
        String trimmed = mediaUrl == null ? "" : mediaUrl.trim();
        if (trimmed.isEmpty()) {
            return new ArrayList<>(candidates);
        }

        String bunnyBase = bunnyVideoBaseUrl(trimmed);
        if (wantsVideo && bunnyBase != null) {
            for (String path : VIDEO_FALLBACK_PATHS) {
                candidates.add(bunnyBase + "/" + path);
            }
        }
        candidates.add(trimmed);
        return new ArrayList<>(candidates);
    }

    /**
     * Derive the Bunny Stream video base URL ("{cdn}/{videoId}") from an HLS
     * playlist, an MP4 rendition, or an iframe embed URL.
     */
    private String bunnyVideoBaseUrl(String mediaUrl) {
        String withoutQuery = mediaUrl.split("\\?")[0];

        Matcher playlist = BUNNY_PLAYLIST.matcher(withoutQuery);
        if (playlist.matches()) {
            return playlist.group(1) + "/" + playlist.group(2);
        }
        Matcher mp4 = BUNNY_MP4.matcher(withoutQuery);
        if (mp4.matches()) {
            return mp4.group(1) + "/" + mp4.group(2);
        }
        Matcher embed = BUNNY_EMBED.matcher(withoutQuery);
        if (embed.matches()) {
            return DEFAULT_STREAM_CDN + "/" + embed.group(1);
        }
        return null;
    }

    private boolean isVideoRequest(String mediaUrl, String mediaType) {
        String type = mediaType == null ? "" : mediaType.trim().toLowerCase(Locale.US);
        if (type.startsWith("video") || type.startsWith("reel")) {
            return true;
        }
        String path = mediaUrl == null
                ? ""
                : mediaUrl.toLowerCase(Locale.US).split("\\?")[0];
        if (path.contains("mediadelivery.net")) {
            return true;
        }
        return path.endsWith(".mp4")
                || path.endsWith(".m3u8")
                || path.endsWith(".m4v")
                || path.endsWith(".mov")
                || path.endsWith(".webm");
    }

    private void launchShareIntent(
            String caption,
            DownloadedMedia media,
            String targetPackage,
            String sourceMediaUrl
    ) {
        try {
            if (activity.isFinishing() || activity.isDestroyed()) {
                media.delete();
                return;
            }
            Uri contentUri = FileProvider.getUriForFile(
                    activity,
                    activity.getPackageName() + ".fileprovider",
                    media.file
            );

            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(media.mimeType);
            String subject = caption == null ? "" : caption.split("\\R", 2)[0].trim();
            if (!TextUtils.isEmpty(subject)) {
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, subject);
            }
            sendIntent.putExtra(Intent.EXTRA_TEXT, caption);
            sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            sendIntent.setClipData(ClipData.newRawUri("Flicks post media", contentUri));

            if (!TextUtils.isEmpty(targetPackage)) {
                sendIntent.setPackage(targetPackage);
                activity.startActivity(sendIntent);
                return;
            }

            activity.startActivity(Intent.createChooser(sendIntent, "Share Flicks post"));
        } catch (ActivityNotFoundException error) {
            media.delete();
            reportShareFailure(
                    caption,
                    targetPackage,
                    "no installed app accepts " + media.mimeType,
                    sourceMediaUrl
            );
        } catch (Exception error) {
            media.delete();
            reportShareFailure(caption, targetPackage, describe(error), sourceMediaUrl);
        }
    }

    /**
     * Nothing could be attached. Share the caption/link and tell the web app
     * the real reason so the user sees why the video was not attached.
     */
    private void reportShareFailure(
            String caption,
            String targetPackage,
            String reason,
            String mediaUrl
    ) {
        final String detail = TextUtils.isEmpty(reason) ? "unknown reason" : reason;
        activity.runOnUiThread(() -> {
            launchTextIntent(caption, targetPackage);
            if (!notifyWebApp(detail, mediaUrl)) {
                showToast("Media could not be attached (" + detail + "); sharing the post link instead.");
            }
        });
    }

    private boolean notifyWebApp(String reason, String mediaUrl) {
        if (webView == null) {
            return false;
        }
        final String script = "if (window.__onAndroidShareResult) { window.__onAndroidShareResult({"
                + " ok: false, reason: " + jsString(reason)
                + ", mediaUrl: " + jsString(mediaUrl == null ? "" : mediaUrl)
                + " }); }";
        try {
            webView.post(() -> {
                try {
                    webView.evaluateJavascript(script, null);
                } catch (Exception ignored) {
                    // The WebView may be gone (activity destroyed); the toast fallback covers it.
                }
            });
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private String resolveMimeType(String contentType, String mediaUrl, boolean wantsVideo) {
        if (!TextUtils.isEmpty(contentType)) {
            String normalized = contentType.split(";")[0].trim().toLowerCase(Locale.US);
            if (normalized.startsWith("video/")) {
                // Concrete mime types share far more reliably than "video/*".
                if (normalized.equals("video/mp4") || normalized.equals("video/quicktime")
                        || normalized.equals("video/webm")) {
                    return normalized;
                }
                return "video/mp4";
            }
            if (normalized.startsWith("image/")) {
                return normalized;
            }
            if (normalized.contains("mpegurl") || normalized.contains("m3u")) {
                return "application/vnd.apple.mpegurl";
            }
        }

        String path = mediaUrl.toLowerCase(Locale.US).split("\\?")[0];
        if (path.endsWith(".mp4")) return "video/mp4";
        if (path.endsWith(".m4v")) return "video/mp4";
        if (path.endsWith(".mov")) return "video/quicktime";
        if (path.endsWith(".webm")) return "video/webm";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".gif")) return "image/gif";
        if (wantsVideo) return "video/mp4";
        return "image/jpeg";
    }

    private String extensionFor(String mimeType, String mediaUrl) {
        String path = mediaUrl.toLowerCase(Locale.US).split("\\?")[0];
        int dot = path.lastIndexOf('.');
        if (dot >= 0 && dot > path.lastIndexOf('/')) {
            String extension = path.substring(dot);
            if (extension.length() <= 8 && !extension.equals(".m3u8")) return extension;
        }
        if ("video/quicktime".equals(mimeType)) return ".mov";
        if ("video/webm".equals(mimeType)) return ".webm";
        if (mimeType.startsWith("video/")) return ".mp4";
        if ("image/png".equals(mimeType)) return ".png";
        if ("image/webp".equals(mimeType)) return ".webp";
        if ("image/gif".equals(mimeType)) return ".gif";
        return ".jpg";
    }

    /** An HLS manifest starts with "#EXTM3U" and is never a shareable media file. */
    private boolean looksLikeHlsManifest(byte[] buffer, int count) {
        if (count < 7) return false;
        return buffer[0] == '#'
                && buffer[1] == 'E'
                && buffer[2] == 'X'
                && buffer[3] == 'T'
                && buffer[4] == 'M'
                && buffer[5] == '3'
                && buffer[6] == 'U';
    }

    private String describe(Throwable error) {
        if (error == null) return "unknown reason";
        String message = error.getMessage();
        if (TextUtils.isEmpty(message)) {
            return error.getClass().getSimpleName();
        }
        return message;
    }

    private String shortUrl(String mediaUrl) {
        if (mediaUrl == null) return "";
        if (mediaUrl.length() <= 90) return mediaUrl;
        return mediaUrl.substring(0, 87) + "...";
    }

    private String jsString(String value) {
        if (value == null) return "\"\"";
        StringBuilder builder = new StringBuilder(value.length() + 16);
        builder.append('"');
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '\\': builder.append("\\\\"); break;
                case '"': builder.append("\\\""); break;
                case '\n': builder.append("\\n"); break;
                case '\r': builder.append("\\r"); break;
                case '\t': builder.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        builder.append(String.format(Locale.US, "\\u%04x", (int) c));
                    } else {
                        builder.append(c);
                    }
            }
        }
        builder.append('"');
        return builder.toString();
    }

    private void showToast(final String message) {
        activity.runOnUiThread(() ->
                Toast.makeText(activity, message, Toast.LENGTH_LONG).show()
        );
    }

    public void shutdown() {
        executor.shutdownNow();
    }

    private static final class DownloadedMedia {
        private final File file;
        private final String mimeType;

        DownloadedMedia(File file, String mimeType) {
            this.file = file;
            this.mimeType = mimeType;
        }

        void delete() {
            if (file != null) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }
}
