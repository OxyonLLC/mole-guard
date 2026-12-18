package co.winlew.app;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.util.Locale;

/**
 * Google Play's Device and Network Abuse policy: an app from Play may not get
 * users to download or install apps from outside Play. Version 1.0.1 (10001)
 * was suspended on 2026-12-02 for exactly that. The app itself never installed
 * anything, but the live winlew.co pages it shows linked to the sideloaded
 * beta APK and to the direct Oxyon Wallet APK.
 *
 * <p>The website now hides those links when it is running inside this app
 * (see src/public/assets/play-safe.js). This class is the native backstop, so
 * that a future page edit cannot bring the problem back: any navigation to an
 * APK or to an APK download page is refused here, whatever the page links to.
 * The Oxyon Wallet's Android page is sent to its Play listing instead.
 */
public class PlaySafeWebViewClient extends BridgeWebViewClient {

    static final String OXYON_WALLET_PACKAGE = "io.oxyon.wallet";

    private final Context context;

    public PlaySafeWebViewClient(Bridge bridge) {
        super(bridge);
        this.context = bridge.getContext();
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        if (handle(request.getUrl())) return true;
        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        if (url != null && handle(Uri.parse(url))) return true;
        return super.shouldOverrideUrlLoading(view, url);
    }

    /** @return true when the navigation was consumed (blocked or redirected). */
    private boolean handle(Uri uri) {
        if (isOxyonWalletAndroidPage(uri)) {
            openPlayListing(context, OXYON_WALLET_PACKAGE);
            return true;
        }
        if (isSideloadUrl(uri, null)) {
            refuse(context);
            return true;
        }
        return false;
    }

    /** True for any URL or download that would hand the user an app from outside Play. */
    static boolean isSideloadUrl(Uri uri, String mimeType) {
        if (mimeType != null && mimeType.toLowerCase(Locale.ROOT).contains("android.package-archive")) return true;
        if (uri == null) return false;
        String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        if (path.endsWith(".apk") || path.endsWith(".xapk") || path.endsWith(".apks")) return true;
        // winlew.co's beta download page and oxyon.io's direct-download folder.
        if (path.startsWith("/jdid93hf8dh")) return true;
        if ((host.equals("oxyon.io") || host.endsWith(".oxyon.io")) && path.startsWith("/downloads/")) return true;
        return false;
    }

    static boolean isOxyonWalletAndroidPage(Uri uri) {
        if (uri == null || uri.getHost() == null || uri.getPath() == null) return false;
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        return (host.equals("oxyon.io") || host.equals("www.oxyon.io"))
                && uri.getPath().toLowerCase(Locale.ROOT).startsWith("/wallet/android");
    }

    static void refuse(Context context) {
        Toast.makeText(context, R.string.play_safe_blocked, Toast.LENGTH_LONG).show();
    }

    static void openPlayListing(Context context, String packageName) {
        Intent market = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(market);
        } catch (ActivityNotFoundException e) {
            Intent web = new Intent(Intent.ACTION_VIEW,
                    Uri.parse("https://play.google.com/store/apps/details?id=" + packageName))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                context.startActivity(web);
            } catch (ActivityNotFoundException ignored) {
                // No Play Store and no browser: nothing sensible left to do.
            }
        }
    }
}
