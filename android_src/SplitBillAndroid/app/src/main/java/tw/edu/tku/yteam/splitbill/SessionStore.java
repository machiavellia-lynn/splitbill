package tw.edu.tku.yteam.splitbill;

import android.content.Context;
import android.content.SharedPreferences;

/** Stores the JWT and the logged-in user's info between launches. */
public final class SessionStore {

    private static final String PREFS = "splitbill_session";

    private final SharedPreferences prefs;

    public SessionStore(Context context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public void save(String token, String studentId, String name, String email) {
        prefs.edit()
                .putString("token", token)
                .putString("studentId", studentId)
                .putString("name", name)
                .putString("email", email)
                .apply();
    }

    public String token() {
        return prefs.getString("token", null);
    }

    public String studentId() {
        return prefs.getString("studentId", "");
    }

    public String name() {
        return prefs.getString("name", "");
    }

    public String email() {
        return prefs.getString("email", "");
    }

    public boolean isLoggedIn() {
        return prefs.getString("token", null) != null;
    }

    public void clear() {
        prefs.edit().clear().apply();
    }
}
