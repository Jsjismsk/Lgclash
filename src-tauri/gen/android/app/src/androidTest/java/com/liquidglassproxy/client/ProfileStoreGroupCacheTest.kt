package com.liquidglassproxy.client

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class ProfileStoreGroupCacheTest {
    @Test fun upgradeKeepsProviderMembersAndSelectionsByNameButTakesIconsFromValidation() {
        val old = JSONArray("""[
            {"name":"Manual","type":"Selector","options":["A","B"],"selected":"B",
             "types":{"A":"Vmess","B":"Shadowsocks"}},
            {"name":"Auto","type":"URLTest","options":["Remote"],"selected":"Remote"}
        ]""")
        val fresh = JSONArray("""[
            {"name":"Auto","type":"URLTest","options":[],"icon":"https://icons.example.invalid/auto.png"},
            {"name":"Manual","type":"Selector","options":["A"],"selected":"A",
             "icon":"https://icons.example.invalid/manual.png"}
        ]""")
        restoreCachedGroupMembers(fresh, old)
        val auto = fresh.getJSONObject(0)
        assertEquals("Auto", auto.getString("name"))
        assertEquals("https://icons.example.invalid/auto.png", auto.getString("icon"))
        assertEquals("Remote", auto.getJSONArray("options").getString(0))
        assertEquals("Remote", auto.getString("selected"))
        val manual = fresh.getJSONObject(1)
        assertEquals("https://icons.example.invalid/manual.png", manual.getString("icon"))
        assertEquals("B", manual.getString("selected"))
        assertEquals("B", manual.getJSONArray("options").getString(1))
        assertEquals("Shadowsocks", manual.getJSONObject("types").getString("B"))
    }

    @Test fun upgradeDoesNotResurrectStaleIconsHiddenGroupsOrInvalidSelections() {
        val old = JSONArray("""[
            {"name":"Removed","type":"Selector","options":["Private"]},
            {"name":"Hidden","type":"Selector","options":["Private"]},
            {"name":"Empty","type":"Selector","options":[]},
            {"name":"Changed","type":"Fallback","options":["Private"]},
            {"name":"Auto","type":"URLTest","options":["Remote"],"selected":"Gone",
             "icon":"https://icons.example.invalid/old.png"}
        ]""")
        val fresh = JSONArray("""[
            {"name":"Changed","type":"Selector","options":["A"],"selected":"A"},
            {"name":"Empty","type":"Selector","options":["A"],"selected":"A"},
            {"name":"Auto","type":"URLTest","options":[]}
        ]""")
        restoreCachedGroupMembers(fresh, old)
        assertEquals(3, fresh.length())
        for (i in 0..1) {
            assertEquals("A", fresh.getJSONObject(i).getJSONArray("options").getString(0))
            assertEquals("A", fresh.getJSONObject(i).getString("selected"))
        }
        assertEquals("", fresh.getJSONObject(2).optString("selected"))
        assertFalse(fresh.getJSONObject(2).has("icon"))
    }
}
