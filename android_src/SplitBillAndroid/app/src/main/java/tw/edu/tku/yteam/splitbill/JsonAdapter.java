package tw.edu.tku.yteam.splitbill;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** Simple list adapter for groups and expenses (JSON rows -> two-line list items). */
public class JsonAdapter extends BaseAdapter {

    private final LayoutInflater inflater;
    private JSONArray items = new JSONArray();

    public JsonAdapter(LayoutInflater inflater) {
        this.inflater = inflater;
    }

    public void setItems(JSONArray arr) {
        items = arr == null ? new JSONArray() : arr;
        notifyDataSetChanged();
    }

    @Override
    public int getCount() {
        return items.length();
    }

    @Override
    public JSONObject getItem(int position) {
        return items.optJSONObject(position);
    }

    @Override
    public long getItemId(int position) {
        return position;
    }

    @Override
    public View getView(int position, View convertView, ViewGroup parent) {
        View v = convertView;
        if (v == null) {
            v = inflater.inflate(android.R.layout.simple_list_item_2, parent, false);
        }
        JSONObject o = getItem(position);
        TextView t1 = v.findViewById(android.R.id.text1);
        TextView t2 = v.findViewById(android.R.id.text2);
        if (o != null) {
            t1.setText(o.optString("name", o.optString("title", "")));
            t2.setText(o.optString("subtitle", o.optString("meta", "")));
        }
        return v;
    }
}
