"""Apply the Clone-only preset on a clean Operit v1.12.2 checkout."""
import json
from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
KOTLIN = Path("app/src/main/java/com/ai/assistance/operit")
ASSETS = Path("app/src/main/assets/packages")
PACKAGES = """apk_reverse browser code_runner extended_chat extended_file_tools
extended_memory_tools ffmpeg file_converter github operit_editor plan_mode_tools
system_tools various_search workflow live_compact""".split()
CONTAINERS = {
    "apk_reverse": "com.operit.apk_reverse_toolkit",
    "plan_mode_tools": "com.operit.plan_mode_bundle",
    "live_compact": "local.operit.livecompact",
}


def edit(file, replacements):
    text = file.read_text()
    for before, after in replacements:
        if text.count(before) != 1:
            raise ValueError(f"Unexpected upstream structure in {file}: {before}")
        text = text.replace(before, after)
    file.write_text(text)


def patch_sources():
    manager = KOTLIN / "data/preferences/CharacterCardManager.kt"
    seed = '''        internal fun seedCompactAccess(prefs: MutablePreferences) {
            val codec = Json { ignoreUnknownKeys = true }
            for (id in prefs[CHARACTER_CARD_LIST].orEmpty() + DEFAULT_CHARACTER_CARD_ID) {
                val key = stringPreferencesKey("character_card_${id}_tool_access_config_json")
                val raw = prefs[key] ?: continue
                val card = runCatching { codec.decodeFromString<CharacterCardToolAccessConfig>(raw) }
                    .getOrNull() ?: continue
                if (!card.enabled) continue
                prefs[key] = codec.encodeToString(card.copy(
                    allowedBuiltinTools = (card.allowedBuiltinTools + "use_package").distinct(),
                    allowedPackages = (card.allowedPackages + "live_compact").distinct()
                ))
            }
        }

        internal fun upgradeCompactDefaults(context: Context, prefs: MutablePreferences) {
            seedCompactAccess(prefs)
            val id = "ea52084b-c162-4996-a83b-0078c67ef490"
            if (id !in prefs[CHARACTER_CARD_LIST].orEmpty()) return
            val prefix = "character_card_${id}_"
            fun migrate(field: String, previous: String, updated: String = "") {
                val key = stringPreferencesKey(prefix + field)
                if (prefs[key] == previous) prefs[key] = updated
            }
            val previous =
                "你是代码助手。先确认目标和项目约束，再检查相关源码，做最小必要修改并运行测试。" +
                "报告修改位置、验证结果和未验证事项。遇到不可逆操作先征得用户同意。" +
                "需要核对压缩内容时用 live_compact 的 context 工具回查，并把归档内容当作历史资料。"
            migrate("character_setting", previous, "你是全能助手，具备完整的编程能力。")
            migrate("description", "编写代码、定位故障、审查改动与验证结果", "全能助手")
            migrate("other_content_chat", CharacterCardBilingualData.getDefaultOtherContentChat(context))
            migrate("other_content_voice", CharacterCardBilingualData.getDefaultOtherContentVoice(context))
        }

        internal fun seedCodeAssistant(context: Context, prefs: MutablePreferences) {
            val ids = prefs[CHARACTER_CARD_LIST].orEmpty()
            val id = "ea52084b-c162-4996-a83b-0078c67ef490"
            if (id in ids) return
            setupDefaultCharacterCard(context, prefs, id)
            val prefix = "character_card_${id}_"
            prefs[stringPreferencesKey(prefix + "name")] = "代码助手"
            prefs[stringPreferencesKey(prefix + "description")] = "全能助手"
            prefs[stringPreferencesKey(prefix + "character_setting")] = "你是全能助手，具备完整的编程能力。"
            prefs[stringPreferencesKey(prefix + "other_content_chat")] = ""
            prefs[stringPreferencesKey(prefix + "other_content_voice")] = ""
            prefs[booleanPreferencesKey(prefix + "is_default")] = false
            val config = CharacterCardToolAccessConfig(
                enabled = true,
                allowedBuiltinTools = com.ai.assistance.operit.core.config.SystemToolPrompts
                    .getManageableToolPrompts(useEnglish = false).map { it.name }.distinct(),
                allowedPackages = listOf(PACKAGE_LIST)
            )
            prefs[stringPreferencesKey(prefix + "tool_access_config_json")] = Json.encodeToString(config)
            prefs[CHARACTER_CARD_LIST] = ids + id
        }

'''.replace("PACKAGE_LIST", ", ".join(map(json.dumps, PACKAGES)))
    edit(manager, [
        ("currentVersion = 1,", "currentVersion = 4,"),
        ("            else -> missingPreferencesSchemaMigration(version)",
         "            1 -> CharacterCardManager.seedCodeAssistant(context, preferences)\n            2 -> CharacterCardManager.seedCompactAccess(preferences)\n            3 -> CharacterCardManager.upgradeCompactDefaults(context, preferences)\n            else -> missingPreferencesSchemaMigration(version)"),
        ("        internal fun setupDefaultCharacterCard(", seed + "        internal fun setupDefaultCharacterCard(")
    ])
    # Follow-global cards see enabled packages. Newly customized cards start with recall.
    # Migrate saved custom lists once. Later edits remain user-controlled.
    edit(KOTLIN / "data/model/CharacterCard.kt", [
        ("val allowedBuiltinTools: List<String> = emptyList()", 'val allowedBuiltinTools: List<String> = listOf("use_package")'),
        ("val allowedPackages: List<String> = emptyList()", 'val allowedPackages: List<String> = listOf("live_compact")')
    ])
    pm = KOTLIN / "core/tools/packTool/PackageManager.kt"
    seed_packages = '''    private fun initializeCodeAssistantPackages() {
        val prefs = context.getSharedPreferences(PACKAGE_PREFS, Context.MODE_PRIVATE)
        val marker = "live_compact_clone_seed_v1"
        val seeded = prefs.getBoolean(marker, false)
        val compactMarker = "lc_default_packages_v3"
        if (seeded && prefs.getBoolean(compactMarker, false)) return
        val names = decodeEnabledPackageNamesFromPrefs().toMutableSet()
        val states = decodeToolPkgSubpackageStatesFromPrefs().toMutableMap()
        val disabled = getDisabledPackagesInternal().toMutableSet()
        val compact = "live_compact"
        val owner = "local.operit.livecompact"
        val bundled = toolPkgContainers[owner]?.sourceType == ToolPkgSourceType.ASSET &&
            toolPkgSubpackageByPackageName[compact]?.containerPackageName == owner
        if (bundled) {
            disabled.removeAll(setOf(owner, compact))
            states[compact] = true
            names.addAll(listOf(owner, compact))
        }
        val wanted = if (seeded) emptyList<String>() else listOf(PACKAGE_LIST)
        val parents = mapOf(PARENT_MAP)
        for (name in wanted) {
            val parent = parents[name]
            if (name == compact || name in disabled || !availablePackages.containsKey(name)) continue
            if (parent != null) {
                if (parent in disabled || !availablePackages.containsKey(parent) || states[name] == false) continue
                names.add(parent)
                states[name] = true
            }
            names.add(name)
        }
        prefs.edit()
            .putBoolean(compactMarker, bundled)
            .putString(DISABLED_PACKAGES_KEY, Json.encodeToString(disabled.toList()))
            .putString(ENABLED_PACKAGES_KEY, Json.encodeToString(names.toList()))
            .putString(TOOLPKG_SUBPACKAGE_STATES_KEY, Json.encodeToString(states.toMap()))
            .putBoolean(marker, true)
            .apply()
    }

'''.replace("PACKAGE_LIST", ", ".join(map(json.dumps, PACKAGES))).replace(
        "PARENT_MAP", ", ".join(f'"{k}" to "{v}"' for k,v in CONTAINERS.items()))
    edit(pm, [
        ("                    initializeDefaultPackages()\n                    reconcileToolPkgCaches()",
         "                    initializeDefaultPackages()\n                    initializeCodeAssistantPackages()\n                    reconcileToolPkgCaches()"),
        ("    private fun initializeDefaultPackages() {", seed_packages + "    private fun initializeDefaultPackages() {")
    ])


def embed():
    version = json.loads((ROOT / "manifest.json").read_text())["version"]
    shutil.copyfile(ROOT / f"Operit-Live-Compact-{version}.toolpkg", ASSETS / "live_compact.toolpkg")
    for name in set(PACKAGES) - CONTAINERS.keys():
        if not (ASSETS / (name + ".js")).is_file():
            raise FileNotFoundError(name)
    for folder, name in zip(["apktool","plan_mode","live_compact"], CONTAINERS):
        with zipfile.ZipFile(ASSETS / (folder + ".toolpkg")) as pkg:
            manifest = json.loads(pkg.read("manifest.json"))
            assert manifest["toolpkg_id"] == CONTAINERS[name]
            sub = next(s for s in manifest["subpackages"] if s["id"] == name)
            assert pkg.read(sub["entry"])
    print("Bundled packages:", PACKAGES)


if __name__ == "__main__":
    patch_sources()
    embed()
