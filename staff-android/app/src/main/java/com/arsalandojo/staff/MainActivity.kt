package com.arsalandojo.staff

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.util.concurrent.Executors

private const val MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024
private const val MAX_DATA_URL_LENGTH = 14 * 1024 * 1024
private const val MAX_DATA_URL_BYTES = 10 * 1024 * 1024

class MainActivity : ComponentActivity() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var errorOverlay: View

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var hasMainFrameError = false

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        val uris = if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            val clipData = data?.clipData
            when {
                clipData != null && clipData.itemCount > 0 ->
                    Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
        } else {
            null
        }
        callback.onReceiveValue(uris)
    }

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics
    ).toInt()

    private fun parseAccentColor(): Int = runCatching {
        Color.parseColor(BuildConfig.ACCENT_HEX)
    }.getOrDefault(Color.parseColor("#6D28D9"))

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(Color.WHITE, Color.WHITE),
            navigationBarStyle = SystemBarStyle.light(Color.WHITE, Color.WHITE)
        )

        val accentColor = parseAccentColor()
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#F6F3FB"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.WHITE)
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = true
            isHorizontalScrollBarEnabled = false
        }

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progressTintList = ColorStateList.valueOf(accentColor)
            progressBackgroundTintList = ColorStateList.valueOf(Color.parseColor("#E9D8FD"))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                dp(3),
                Gravity.TOP
            )
        }

        errorOverlay = buildErrorOverlay(accentColor)

        root.addView(webView)
        root.addView(progressBar)
        root.addView(errorOverlay)
        setContentView(root)

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        configureWebView()
        webView.loadUrl(BuildConfig.START_URL)

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )
    }

    private fun buildErrorOverlay(accentColor: Int): View {
        val wrapper = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#F6F3FB"))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(28), dp(24), dp(24))
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = dp(20).toFloat()
                setStroke(dp(1), Color.parseColor("#E2D4F8"))
            }
            elevation = dp(4).toFloat()
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            ).apply {
                setMargins(dp(24), dp(24), dp(24), dp(24))
            }
        }

        val titleView = TextView(this).apply {
            text = getString(R.string.error_title)
            setTextColor(Color.parseColor("#1E1B4B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
        }

        val bodyView = TextView(this).apply {
            text = getString(R.string.error_body)
            setTextColor(Color.parseColor("#5B556B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(20))
        }

        val retryBtn = Button(this).apply {
            text = getString(R.string.action_retry)
            setTextColor(Color.WHITE)
            isAllCaps = false
            minimumHeight = dp(48)
            background = GradientDrawable().apply {
                setColor(accentColor)
                cornerRadius = dp(12).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(48)
            )
            setOnClickListener {
                hasMainFrameError = false
                errorOverlay.visibility = View.GONE
                if (webView.url.isNullOrBlank()) {
                    webView.loadUrl(BuildConfig.START_URL)
                } else {
                    webView.reload()
                }
            }
        }

        card.addView(titleView)
        card.addView(bodyView)
        card.addView(retryBtn)
        wrapper.addView(card)
        return wrapper
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
            loadsImagesAutomatically = true
            blockNetworkImage = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }

        webView.addJavascriptInterface(
            StaffBridge(
                context = this,
                webViewProvider = { webView },
                onError = { msg -> showToast(msg) },
                onSaveDataUrl = { dataUrl, fileName, mimeType ->
                    ioExecutor.execute {
                        val ok = saveDataUriAndShare(dataUrl, fileName, mimeType)
                        if (!ok) showToast(getString(R.string.error_download))
                    }
                }
            ),
            "AndroidDojoBridge"
        )

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    val intent = params?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                    filePickerLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    filePathCallback = null
                    false
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                hasMainFrameError = false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                if (!hasMainFrameError) {
                    errorOverlay.visibility = View.GONE
                }
                runCatching { CookieManager.getInstance().flush() }
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: ""
                if (scheme == "javascript") return true
                if (scheme == "about" || scheme == "data" || scheme == "blob") return false

                if (scheme == "intent") {
                    runCatching {
                        val intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply {
                            addCategory(Intent.CATEGORY_BROWSABLE)
                            component = null
                            selector = null
                        }
                        startActivity(intent)
                    }.onFailure {
                        showToast(getString(R.string.error_open_link))
                    }
                    return true
                }

                if (scheme == "tel" || scheme == "mailto" || scheme == "sms") {
                    val action = if (scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_VIEW
                    runCatching { startActivity(Intent(action, uri)) }
                        .onFailure { showToast(getString(R.string.error_open_link)) }
                    return true
                }

                val host = uri.host?.lowercase() ?: ""
                if (isAllowedHost(host)) {
                    return scheme != "https"
                }

                if (scheme == "https" || scheme == "http") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                        .onFailure { showToast(getString(R.string.error_open_link)) }
                }
                return true
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    val code = error?.errorCode ?: 0
                    if (code != -1 && code != ERROR_UNSUPPORTED_SCHEME) {
                        hasMainFrameError = true
                        errorOverlay.visibility = View.VISIBLE
                    }
                }
            }
        }

        webView.setDownloadListener { downloadUrl, _, contentDisposition, mimeType, _ ->
            val guessedName = URLUtil.guessFileName(downloadUrl, contentDisposition, mimeType)
            when {
                downloadUrl.startsWith("blob:", ignoreCase = true) -> {
                    val escapedUrl = JSONObject.quote(downloadUrl)
                    val escapedName = JSONObject.quote(guessedName)
                    val escapedMime = JSONObject.quote(mimeType ?: "")
                    webView.evaluateJavascript(
                        """
                        (function(){
                          fetch($escapedUrl)
                            .then(function(r){ return r.blob(); })
                            .then(function(b){
                              var reader=new FileReader();
                              reader.onloadend=function(){
                                if(window.AndroidDojoBridge){
                                  window.AndroidDojoBridge.saveDataUrlFile(reader.result, $escapedName, b.type || $escapedMime);
                                }
                              };
                              reader.readAsDataURL(b);
                            })
                            .catch(function(){
                              if(window.AndroidDojoBridge){
                                window.AndroidDojoBridge.saveDataUrlFile('', $escapedName, $escapedMime);
                              }
                            });
                        })();
                        """.trimIndent(),
                        null
                    )
                }
                downloadUrl.startsWith("data:", ignoreCase = true) -> {
                    ioExecutor.execute {
                        val ok = saveDataUriAndShare(downloadUrl, guessedName, mimeType)
                        if (!ok) showToast(getString(R.string.error_download))
                    }
                }
                else -> {
                    ioExecutor.execute {
                        val ok = downloadAndShareFile(downloadUrl, contentDisposition, mimeType)
                        if (!ok) showToast(getString(R.string.error_download))
                    }
                }
            }
        }
    }

    private fun isAllowedHost(host: String): Boolean {
        val allowed = BuildConfig.ALLOWED_HOST.lowercase()
        return host == allowed || host.endsWith(".$allowed")
    }

    private fun isAllowedDownloadUrl(url: URL): Boolean {
        if (!url.protocol.equals("https", ignoreCase = true)) return false
        val host = url.host?.lowercase() ?: return false
        return isAllowedHost(host)
    }

    private fun sanitizeExportFileName(raw: String?, fallback: String): String {
        val clean = (raw ?: "")
            .trim('"', ' ', ';')
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .trimStart('.')
        return if (clean.isBlank() || clean == "." || clean == "..") fallback else clean.take(100)
    }

    private fun resolveContainedExportTarget(safeName: String): File? {
        val dir = File(cacheDir, "exports").apply { mkdirs() }
        val target = File(dir, safeName)
        return if (target.canonicalPath.startsWith(dir.canonicalPath + File.separator)) target else null
    }

    private fun downloadAndShareFile(
        url: String,
        contentDisposition: String?,
        mimeType: String?
    ): Boolean = runCatching {
        runCatching { CookieManager.getInstance().flush() }
        var currentUrl = URL(url)
        if (!isAllowedDownloadUrl(currentUrl)) return false
        var conn: HttpURLConnection? = null
        var hops = 0
        while (hops < 4) {
            if (!isAllowedDownloadUrl(currentUrl)) return false
            val candidate = (currentUrl.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 10000
                readTimeout = 15000
                CookieManager.getInstance().getCookie(currentUrl.toString())?.let { cookie ->
                    setRequestProperty("Cookie", cookie)
                }
            }
            val code = candidate.responseCode
            if (code in 300..399) {
                val location = candidate.getHeaderField("Location")
                candidate.disconnect()
                if (location.isNullOrBlank()) return false
                val nextUrl = URL(currentUrl, location)
                if (!isAllowedDownloadUrl(nextUrl) || !nextUrl.host.equals(currentUrl.host, ignoreCase = true)) {
                    return false
                }
                currentUrl = nextUrl
                hops++
                continue
            }
            conn = candidate
            break
        }
        val activeConn = conn ?: return false
        if (activeConn.responseCode !in 200..299) {
            activeConn.disconnect()
            return false
        }
        val dispHeader = activeConn.getHeaderField("Content-Disposition") ?: contentDisposition
        val utf8Name = dispHeader
            ?.let { Regex("""filename\*\s*=\s*UTF-8''([^;\r\n]+)""", RegexOption.IGNORE_CASE).find(it)?.groupValues?.getOrNull(1) }
            ?.let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrNull() }
        val plainName = dispHeader
            ?.let { Regex("""filename\s*=\s*"?([^";\r\n]+)"?""", RegexOption.IGNORE_CASE).find(it)?.groupValues?.getOrNull(1) }
        val rawName = sanitizeExportFileName(
            utf8Name ?: plainName ?: URLUtil.guessFileName(currentUrl.toString(), dispHeader, mimeType),
            "arslan-dojo-export.csv"
        )
        val target = resolveContainedExportTarget(rawName) ?: run {
            activeConn.disconnect()
            return false
        }
        var totalBytes = 0
        val buf = ByteArray(8192)
        activeConn.inputStream.use { input ->
            target.outputStream().use { out ->
                while (true) {
                    val read = input.read(buf)
                    if (read == -1) break
                    totalBytes += read
                    if (totalBytes > MAX_DOWNLOAD_BYTES) {
                        activeConn.disconnect()
                        runCatching { target.delete() }
                        return false
                    }
                    out.write(buf, 0, read)
                }
            }
        }
        val resolvedMime = mimeType ?: activeConn.contentType ?: "text/csv"
        activeConn.disconnect()
        shareExportedFile(target, resolvedMime, rawName)
        true
    }.getOrDefault(false)

    private fun saveDataUriAndShare(
        dataUrl: String,
        fileName: String?,
        mimeType: String?
    ): Boolean = runCatching {
        if (!dataUrl.startsWith("data:", ignoreCase = true) || dataUrl.length > MAX_DATA_URL_LENGTH) return false
        val commaIndex = dataUrl.indexOf(',')
        if (commaIndex == -1) return false
        val header = dataUrl.substring(5, commaIndex)
        val payload = dataUrl.substring(commaIndex + 1)
        val resolvedMime = mimeType?.takeIf { it.isNotBlank() }
            ?: header.substringBefore(';').takeIf { it.contains('/') }
            ?: "application/octet-stream"
        val bytes = if (header.contains(";base64", ignoreCase = true)) {
            Base64.decode(payload, Base64.DEFAULT)
        } else {
            Uri.decode(payload).toByteArray(Charsets.UTF_8)
        }
        if (bytes.size > MAX_DATA_URL_BYTES) return false
        val safeName = sanitizeExportFileName(fileName, "arslan-dojo-export.csv")
        val target = resolveContainedExportTarget(safeName) ?: return false
        target.writeBytes(bytes)
        shareExportedFile(target, resolvedMime, safeName)
        true
    }.getOrDefault(false)

    private fun shareExportedFile(target: File, mimeType: String, displayName: String) {
        val uri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", target)
        mainHandler.post {
            val share = Intent(Intent.ACTION_SEND).apply {
                type = mimeType
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(share, displayName))
        }
    }

    private fun showToast(message: String) {
        mainHandler.post {
            Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        }
    }

    override fun onPause() {
        runCatching { CookieManager.getInstance().flush() }
        webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        webView.destroy()
        ioExecutor.shutdown()
        super.onDestroy()
    }
}

private class StaffBridge(
    private val context: Context,
    private val webViewProvider: () -> WebView?,
    private val onError: (String) -> Unit,
    private val onSaveDataUrl: (String, String?, String?) -> Unit
) {
    @JavascriptInterface
    fun flushCookies() {
        runCatching { CookieManager.getInstance().flush() }
    }

    @JavascriptInterface
    fun onPortalGoogleLoginComplete() {
        flushCookies()
    }

    @JavascriptInterface
    fun copyText(text: String?): Boolean {
        if (text.isNullOrEmpty()) return false
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
        Handler(Looper.getMainLooper()).post {
            runCatching { cm.setPrimaryClip(ClipData.newPlainText("arslan_dojo", text)) }
        }
        return true
    }

    @JavascriptInterface
    fun saveDataUrlFile(dataUrl: String?, fileName: String?) {
        saveDataUrlFile(dataUrl, fileName, null)
    }

    @JavascriptInterface
    fun saveDataUrlFile(dataUrl: String?, fileName: String?, mimeType: String?) {
        if (dataUrl.isNullOrBlank()) {
            onError(context.getString(R.string.error_download))
            return
        }
        onSaveDataUrl(dataUrl, fileName, mimeType)
    }

    @JavascriptInterface
    fun printPage() {
        val wv = webViewProvider() ?: return
        wv.post {
            runCatching {
                val pm = context.getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return@post
                val adapter = wv.createPrintDocumentAdapter("arsalan-dojo-staff")
                pm.print("arsalan-dojo-staff", adapter, PrintAttributes.Builder().build())
            }.onFailure {
                onError(context.getString(R.string.error_print))
            }
        }
    }
}
