package tw.edu.tku.yteam.splitbill;

import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * Minimal HTTP client for the SplitBill server. Uses HttpURLConnection and
 * org.json only (both ship with Android) so the project has no third-party
 * dependencies and builds offline.
 */
public final class ApiClient {

    /** Base URL. Emulator reaches the host PC as 10.0.2.2 (cleartext allowed). */
    public static String baseUrl = "http://10.0.2.2:3100";

    private static final ExecutorService POOL = Executors.newFixedThreadPool(4);

    public static class ApiException extends Exception {
        public ApiException(String message) { super(message); }
    }

    public static class ApiResponse {
        public final int status;
        public final JSONObject json;
        public ApiResponse(int status, JSONObject json) {
            this.status = status;
            this.json = json;
        }
        /** Data payload under "data", or null. */
        public JSONObject data() {
            return json == null ? null : json.optJSONObject("data");
        }
        public boolean ok() {
            return json != null && json.optBoolean("success", false);
        }
        public String error() {
            return json == null ? ("HTTP " + status) : json.optString("error", "HTTP " + status);
        }
    }

    public interface Callback {
        void done(ApiResponse response, ApiException error);
    }

    /** GET/POST/PUT/DELETE with JSON body; runs on a worker thread. */
    public static Future<?> request(String method, String path, JSONObject body,
                                    String token, Callback cb) {
        return POOL.submit(() -> {
            ApiResponse res = null;
            ApiException err = null;
            try {
                res = requestBlocking(method, path, body, token);
            } catch (ApiException e) {
                err = e;
            }
            final ApiResponse fRes = res;
            final ApiException fErr = err;
            cb.done(fRes, fErr);
        });
    }

    /** Synchronous variant for simple call sites. */
    public static ApiResponse requestBlocking(String method, String path,
                                              JSONObject body, String token)
            throws ApiException {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(baseUrl + path);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(15000);
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            if (body != null) {
                conn.setDoOutput(true);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = conn.getResponseCode();
            java.io.InputStream is =
                    status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            StringBuilder sb = new StringBuilder();
            if (is != null) {
                try (BufferedReader br = new BufferedReader(
                        new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
            }
            JSONObject json = null;
            String text = sb.toString();
            if (!text.isEmpty()) {
                try {
                    json = new JSONObject(text);
                } catch (Exception ignored) {
                }
            }
            return new ApiResponse(status, json);
        } catch (Exception e) {
            Log.e("ApiClient", "request failed", e);
            throw new ApiException("Cannot reach server at " + baseUrl
                    + " — check that SplitBill is running. (" + e.getMessage() + ")");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
