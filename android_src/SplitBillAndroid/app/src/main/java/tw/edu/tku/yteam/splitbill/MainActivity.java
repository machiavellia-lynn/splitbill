package tw.edu.tku.yteam.splitbill;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * SplitBill Android client. One activity, two views: login/register and the
 * group screen (groups list, expenses, balances, settlements). All data comes
 * from the same server the browser and Electron clients use, so a change made
 * in any client shows up in the others.
 */
public class MainActivity extends AppCompatActivity {

    private SessionStore session;
    private JsonAdapter groupAdapter;
    private JsonAdapter expenseAdapter;
    private JSONArray groups = new JSONArray();
    private JSONObject currentGroup = null;

    private View authView;
    private View appView;

    // ---- lifecycle -------------------------------------------------------

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        session = new SessionStore(this);

        authView = findViewById(R.id.authView);
        appView = findViewById(R.id.appView);

        bindAuth();
        bindApp();

        groupAdapter = new JsonAdapter(getLayoutInflater());
        ((ListView) findViewById(R.id.groupList)).setAdapter(groupAdapter);
        expenseAdapter = new JsonAdapter(getLayoutInflater());
        ((ListView) findViewById(R.id.expenseList)).setAdapter(expenseAdapter);

        if (session.isLoggedIn()) {
            showApp();
        } else {
            showAuth();
        }
    }

    // ---- auth ------------------------------------------------------------

    private void bindAuth() {
        Button login = findViewById(R.id.btnLogin);
        Button register = findViewById(R.id.btnRegister);
        login.setOnClickListener(v -> {
            String email = text(R.id.loginEmail);
            String pass = text(R.id.loginPassword);
            if (email.isEmpty() || pass.isEmpty()) {
                toast("Fill email and password");
                return;
            }
            JSONObject body = new JSONObject();
            try {
                body.put("email", email);
                body.put("password", pass);
            } catch (Exception ignored) {
            }
            ApiClient.request("POST", "/api/auth/login", body, null, (res, err) -> runOnUiThread(() -> {
                if (err != null) { toast(err.getMessage()); return; }
                if (!res.ok()) { toast(res.error()); return; }
                JSONObject d = res.data();
                try {
                    session.save(d.getString("token"), d.getJSONObject("user").getString("studentId"),
                            d.getJSONObject("user").getString("name"), email);
                } catch (Exception e) {
                    toast("Unexpected login response");
                    return;
                }
                showApp();
            }));
        });
        register.setOnClickListener(v -> {
            JSONObject body = new JSONObject();
            try {
                body.put("studentId", text(R.id.regStudentId));
                body.put("name", text(R.id.regName));
                body.put("email", text(R.id.regEmail));
                body.put("password", text(R.id.regPassword));
            } catch (Exception ignored) {
            }
            ApiClient.request("POST", "/api/auth/register", body, null, (res, err) -> runOnUiThread(() -> {
                if (err != null) { toast(err.getMessage()); return; }
                if (!res.ok()) { toast(res.error()); return; }
                toast("Registered — now log in");
            }));
        });
    }

    private void showAuth() {
        authView.setVisibility(View.VISIBLE);
        appView.setVisibility(View.GONE);
    }

    private void showApp() {
        authView.setVisibility(View.GONE);
        appView.setVisibility(View.VISIBLE);
        ((TextView) findViewById(R.id.helloLabel))
                .setText(getString(R.string.hello_format, session.name()));
        loadGroups();
    }

    // ---- groups ----------------------------------------------------------

    private void bindApp() {
        findViewById(R.id.btnLogout).setOnClickListener(v -> {
            session.clear();
            showAuth();
        });
        findViewById(R.id.btnAddGroup).setOnClickListener(v -> {
            EditText et = findViewById(R.id.newGroupName);
            String name = et.getText().toString().trim();
            if (name.isEmpty()) { toast("Group name?"); return; }
            JSONObject body = new JSONObject();
            try { body.put("name", name); } catch (Exception ignored) {}
            ApiClient.request("POST", "/api/groups", body, session.token(), (res, err) ->
                    runOnUiThread(() -> {
                        if (err != null) { toast(err.getMessage()); return; }
                        if (!res.ok()) { toast(res.error()); return; }
                        et.setText("");
                        loadGroups();
                    }));
        });
        findViewById(R.id.btnAddExpense).setOnClickListener(v -> addExpense());
        findViewById(R.id.btnRefresh).setOnClickListener(v -> {
            loadGroups();
            if (currentGroup != null) loadGroupDetail(currentGroup.optInt("id", -1));
        });
        ((ListView) findViewById(R.id.groupList)).setOnItemClickListener((p, v, pos, id) -> {
            JSONObject g = groupAdapter.getItem(pos);
            if (g != null) loadGroupDetail(g.optInt("id", -1));
        });
    }

    private void loadGroups() {
        ApiClient.request("GET", "/api/groups", null, session.token(), (res, err) ->
                runOnUiThread(() -> {
                    if (err != null) { toast(err.getMessage()); return; }
                    if (!res.ok()) { toast(res.error()); return; }
                    JSONArray arr = res.data() == null ? null : res.data().optJSONArray("groups");
                    if (arr == null && res.data() != null) {
                        // some endpoints return the array directly
                        try {
                            arr = res.data().getJSONArray("data");
                        } catch (Exception ignored) {}
                    }
                    groups = arr == null ? new JSONArray() : arr;
                    for (int i = 0; i < groups.length(); i++) {
                        JSONObject g = groups.optJSONObject(i);
                        if (g != null) {
                            int members = g.optInt("memberCount", 0);
                            g.remove("meta");
                            try {
                                g.put("meta", members + " members · my balance "
                                        + money(g.optLong("myNetBalance", 0)));
                            } catch (Exception ignored) {}
                        }
                    }
                    groupAdapter.setItems(groups);
                }));
    }

    private void loadGroupDetail(int groupId) {
        ApiClient.request("GET", "/api/groups/" + groupId, null, session.token(), (res, err) ->
                runOnUiThread(() -> {
                    if (err != null || !res.ok()) {
                        toast(err != null ? err.getMessage() : res.error());
                        return;
                    }
                    currentGroup = res.data();
                    if (currentGroup == null) return;
                    findViewById(R.id.groupDetail).setVisibility(View.VISIBLE);
                    ((TextView) findViewById(R.id.groupTitle))
                            .setText(currentGroup.optString("name", "Group"));
                    JSONArray members = currentGroup.optJSONArray("members");
                    ((TextView) findViewById(R.id.groupMembers)).setText(members == null ? ""
                            : members.length() + " members");
                    loadExpenses(groupId);
                    loadBalances(groupId);
                }));
    }

    // ---- expenses / balances ----------------------------------------------

    private void addExpense() {
        if (currentGroup == null) { toast("Pick a group first"); return; }
        EditText title = findViewById(R.id.expTitle);
        EditText amount = findViewById(R.id.expAmount);
        String t = title.getText().toString().trim();
        long amt;
        try {
            amt = Long.parseLong(amount.getText().toString().trim());
        } catch (Exception e) {
            toast("Amount must be a whole TWD number");
            return;
        }
        if (t.isEmpty() || amt <= 0) { toast("Title and amount required"); return; }
        JSONObject body = new JSONObject();
        try {
            body.put("title", t);
            body.put("amount", amt);
            body.put("category", "other");
            body.put("splitType", "equal");
        } catch (Exception ignored) {}
        int gid = currentGroup.optInt("id", -1);
        ApiClient.request("POST", "/api/groups/" + gid + "/expenses", body, session.token(),
                (res, err) -> runOnUiThread(() -> {
                    if (err != null) { toast(err.getMessage()); return; }
                    if (!res.ok()) { toast(res.error()); return; }
                    title.setText("");
                    amount.setText("");
                    loadExpenses(gid);
                    loadBalances(gid);
                }));
    }

    private void loadExpenses(int groupId) {
        ApiClient.request("GET", "/api/groups/" + groupId + "/expenses", null, session.token(),
                (res, err) -> runOnUiThread(() -> {
                    if (err != null || !res.ok()) return;
                    JSONArray arr = res.data() == null ? new JSONArray()
                            : res.data().optJSONArray("expenses");
                    if (arr == null) arr = new JSONArray();
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject e = arr.optJSONObject(i);
                        if (e != null) {
                            try {
                                e.put("meta", money(e.optLong("amount", 0)) + " · "
                                        + e.optString("payerName", "?") + " · "
                                        + e.optString("category", ""));
                            } catch (Exception ignored) {}
                        }
                    }
                    expenseAdapter.setItems(arr);
                }));
    }

    private void loadBalances(int groupId) {
        ApiClient.request("GET", "/api/groups/" + groupId + "/balances", null, session.token(),
                (res, err) -> runOnUiThread(() -> {
                    TextView tv = findViewById(R.id.balanceText);
                    if (err != null || !res.ok()) { tv.setText("—"); return; }
                    JSONArray arr = res.data() == null ? null : res.data().optJSONArray("balances");
                    if (arr == null) { tv.setText("—"); return; }
                    StringBuilder sb = new StringBuilder();
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject b = arr.optJSONObject(i);
                        if (b == null) continue;
                        sb.append(b.optString("name", "?")).append(": ")
                                .append(money(b.optLong("netBalance", 0))).append("\n");
                    }
                    tv.setText(sb.toString());
                }));
    }

    // ---- helpers -----------------------------------------------------------

    @SuppressLint("DefaultLocale")
    private static String money(long v) {
        return (v < 0 ? "-NT$" : "NT$") + Math.abs(v);
    }

    private String text(int id) {
        return ((EditText) findViewById(id)).getText().toString().trim();
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }
}
