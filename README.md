# Exports Branch Diff

[English](#english) · [Türkçe](#türkçe)

## English

A local Node.js prototype for package maintainers reviewing two manifests. Ask which branch of `exports` wins for **one exact subpath** under each explicit set of conditions. Read both decision traces to see why a target changed or why a different branch still points to the same file.

Run from this directory with Node.js. No install or build step. The examples use the fictional `imaginary-beacon` manifests.

```sh
node cli.mjs --help
node cli.mjs fixtures/before.json fixtures/after.json --subpath . --conditions node,import --conditions node,require
node cli.mjs fixtures/before.json fixtures/after.json --subpath . --conditions node
node cli.mjs fixtures/before.json fixtures/after.json --subpath ./signal --conditions browser --fail-on-change
node cli.mjs fixtures/before.json fixtures/after.json --subpath ./internal --conditions - --json
node --test
```

| Subpath | Conditions | Before | After | Why |
| --- | --- | --- | --- | --- |
| `.` | node,import | ./esm.js | ./portable.js | The new top-level import branch wins before node. |
| `.` | node,require | ./common.cjs | ./common.cjs | The new import key is checked and skipped. |
| `.` | node | ./fallback.js | ./fallback.js | Both nested objects exhaust their options and return to the parent. |
| `./signal` | browser | ./signal.js | ./signal.js | default now comes first. This command exits 1. |
| `./internal` | `-` (empty set) | blocked | no-match | An explicit null becomes an inactive node condition. |

### Reading the trace

Repeat `--conditions` to compare profiles in input order. Names are case-sensitive, deduplicated and sorted for display. Use `-` for no active names (displayed as `[]`). No environment conditions are inferred. Each profile is a user assumption. Actual conditions depend on Node version, flags and environment.

Following Node's [conditional exports](https://nodejs.org/api/packages.html#conditional-exports) and [nested conditions](https://nodejs.org/api/packages.html#nested-conditions), keys are visited in manifest order. An inactive key is skipped. A listed key matches and `default` always matches, even first. A nested object with no result resumes at the next parent key (`fallthrough`). A string selects a literal `target` and null ends the search as `blocked`. Later siblings are marked `skipped-after-selection` without descending into them. A missing exact key or exhausted search gives `no-match`.

### Accepted input

- Two regular local UTF-8 JSON files, each a manifest object. Duplicate decoded names anywhere are invalid, including escaped equivalents. The syntax pass uses JSON.parse and a second walk checks original tokens before using the parsed data.
- A nonempty `exports` map with exact keys `.` or `./...`. A string or nonempty condition object at the root is shorthand for `.`. Root `exports: null` and absent exports are unsupported. Under a key, a value can be a target string, null or a nonempty condition object, recursively.
- Targets and non-root subpaths start with `./` and have one or more slash-separated segments matching `[A-Za-z0-9_.-]+`. Exclude segments `.`, `..` and case-insensitive `node_modules`. Maximum 256 characters including prefix. No empty segments, trailing slash, patterns, percent encoding, query, fragment, backslash or absolute path. No extension is required.
- Condition names match `[A-Za-z_][A-Za-z0-9_-]{0,63}`. No numeric keys. Arrays, mixed maps, nested subpath maps and other unsupported forms anywhere in exports invalidate the comparison, even in an unvisited branch. Only the first issue per side is reported. Other fields including `imports` and `main` are ignored and never used for fallback.
- Per file, at most 262144 bytes, 32 JSON container levels counting the manifest, and 512 exports values counting the root and containers. At most 8 profiles with 32 names each before deduplication.

### Automation

`--json` writes deterministic JSON to stdout. Version 1 has `schemaVersion`, `subpath` and `rows`. Each row holds `conditions`, `change`, `before` and `after`. Each side has a status and either an ordered trace with an optional target or an issue with location and reason. Locations are JSON Pointers, where `~1` means slash, `~0` means tilde and `""` means document root. Usage errors have `schemaVersion` and `error`.

| Exit | Meaning |
| --- | --- |
| 0 | Successful comparison by default, including differences. Also help. |
| 1 | Only with `--fail-on-change` and at least one `outcome` (status or target changed) or `trace-only` (same result, different events including skipped keys). |
| 2 | Invalid arguments, file, encoding, JSON, duplicate, byte or depth limit. Takes precedence over 3. |
| 3 | Unsupported exports structure, spelling or value count. |

`none` means identical result and trace. Edits to unseen target values may therefore have no effect. An invalid or unsupported side gives `unavailable`, while a valid peer still shows its trace.

### Evidence and limits

The CLI reads manifests as data. It never opens targets, resolves packages, starts commands or makes network requests. Supply local paths on a local filesystem. It cannot identify every mapped drive or redirected ancestor directory.

`node --test` passed 12 tests on Node **v26.13.1, win32 x64**. The differential test creates four fictional packages with empty targets in a temporary directory here. It checks 21 requests with both `import.meta.resolve` and `require.resolve` (42 comparisons), then removes the directory. The test imports its own adapter and never executes a target. The model uses `node,import` and `node,require` for keys relevant to these examples. The APIs expose resolved paths or errors, not the internal trace. Both blocked and unmatched requests produced `ERR_PACKAGE_PATH_NOT_EXPORTED`. Separate model tests check the distinction.

The subset is intentionally stricter than Node. `unsupported` describes a limit of this tool. Unsupported forms, invalid inputs and input limits were tested against the CLI or model only. A malformed JSON offset is shown only when recognized in the installed parser's diagnostic.

Other platforms, Node versions, loaders, real packages and arbitrary condition combinations were not tested. This tool does not verify target existence, loadability, runtime success, bundler or TypeScript behavior, ABI or semver compatibility, or every subpath. It makes no release or compatibility verdict.

### Related work and contributions

- [ESModules static package checker](https://esmodules.com/tools/)
- [The Node Book module resolution inspector lab](https://thenodebook.com/labs/module-resolution-inspector)
- [Package Exports Resolver](https://leej.uk/tools/package-exports-resolver)

Skydive contributed the idea, research and direction. The implementation and tests were developed with OpenAI Codex assistance. Codex also generated the fictional examples and documentation.

## Türkçe

Bu yerel Node.js prototipi, iki manifesti inceleyen paket bakımcısına **tek bir tam alt yol** ve seçtiği koşul kümeleri için hangi `exports` dalının seçildiğini gösterir. Önceki ve sonraki izlerden hedefin neden değiştiğini veya farklı dalların nasıl aynı hedefe ulaştığını okuyabilirsiniz.

Kurulum veya derleme gerekmez. Komutları bu klasörde çalıştırın. Örnekler kurgusal `imaginary-beacon` paketini kullanır.

```sh
node cli.mjs --help
node cli.mjs fixtures/before.json fixtures/after.json --subpath . --conditions node,import --conditions node,require
node cli.mjs fixtures/before.json fixtures/after.json --subpath . --conditions node
node cli.mjs fixtures/before.json fixtures/after.json --subpath ./signal --conditions browser --fail-on-change
node cli.mjs fixtures/before.json fixtures/after.json --subpath ./internal --conditions - --json
node --test
```

- Kök yolda `node,import` için yeni üst düzey `import` dalı önce gelir. Hedef `./esm.js` yolundan `./portable.js` yoluna değişir. `node,require` için yeni dal atlanır ve hedef yine `./common.cjs` olur.
- Yalnız `node` etkinse iki sürümde de iç nesne sonuç vermez. Üst nesnedeki `default` üzerinden `./fallback.js` seçilir.
- `./signal` için `browser` yerine artık önce `default` seçilir. İki dal da `./signal.js` hedefine gider. İz değiştiği için örnekteki komut 1 döndürür.
- `./internal` için boş kümede önce açık bir engel, sonra eşleşme yokluğu görülür.

### İz nasıl okunur?

Her profil için `--conditions` seçeneğini tekrarlayın. Profiller giriş sırasını korur. Adlar büyük ve küçük harfe duyarlıdır, tekrarlardan arındırılıp sıralanır. Boş küme için `-` kullanın. Çıktıda bu küme `[]` olarak görünür. Ortamdan koşul eklenmez. Profiller kullanıcının varsayımıdır. Gerçek koşullar Node sürümüne, seçeneklere ve ortama bağlıdır.

Node'un [koşullu dışa aktarımlar](https://nodejs.org/api/packages.html#conditional-exports) ve [iç içe koşullar](https://nodejs.org/api/packages.html#nested-conditions) belgelerinde açıklandığı gibi, önceliği manifestteki anahtar sırası belirler. Listede olmayan koşul atlanır (`inactive`). Listedeki koşul eşleşir (`matched`). `default` ilk sırada bile daima eşleşir. İç nesne sonuç vermezse üst nesnenin sonraki anahtarına geçilir (`fallthrough`). Dize hedefi seçer (`target`), null aramayı engelleyerek sonlandırır (`blocked`). Sonraki kardeşler içlerine girilmeden `skipped-after-selection` olarak işaretlenir. Tam anahtar yoksa veya arama sonuçsuz biterse durum `no-match` olur.

### Kabul edilen girdiler

- İki yerel, normal UTF-8 JSON dosyasının kökü nesne olmalıdır. Kaçışlar çözüldüğünde aynı olan anahtarlar dahil dosyanın herhangi bir yerindeki yinelenen adlar reddedilir. JSON.parse ile sözdizimi denetlenir, ardından sonuç kullanılmadan önce özgün metindeki anahtarlar taranır.
- `exports` boş olmayan bir nesne içinde `.` veya `./...` tam yollarını eşler. Kök düzeyindeki dize veya boş olmayan koşul nesnesi `.` kısaltmasıdır. Eksik `exports` ve kökte `exports: null` desteklenmez. Bir anahtarın değeri hedef dizesi, null veya iç içe geçebilen, boş olmayan koşul nesnesidir.
- Hedefler ve kök dışındaki yollar `./` ile başlar. Ardından eğik çizgiyle ayrılmış, her biri `[A-Za-z0-9_.-]+` biçiminde en az bir parça gelir. `.`, `..` ve harf büyüklüğünden bağımsız olarak `node_modules` parçaları yasaktır. Ön ek dahil en çok 256 karakter kabul edilir. Boş parça, sonda eğik çizgi, desen, yüzde kodlaması, sorgu, URL parçası, ters eğik çizgi ve mutlak yol kabul edilmez. Uzantı zorunlu değildir.
- Koşul adları `[A-Za-z_][A-Za-z0-9_-]{0,63}` biçimindedir. Sayısal anahtarlar, diziler, karma nesneler ve iç içe alt yol eşlemeleri desteklenmez. Ziyaret edilmeyen dallar dahil tüm `exports` yapısı denetlenir. Her taraf için ilk sorun bildirilir. `imports`, `main` ve diğer alanlar yok sayılır, alternatif çözüm olarak kullanılmaz.
- Dosya başına en çok 262144 bayt, manifest dahil 32 kapsayıcı düzeyi ve kök ile nesneler dahil 512 `exports` değeri kabul edilir. En çok 8 profil ve tekrarlar çıkarılmadan önce profil başına 32 ad kullanılabilir.

### Otomasyon ve çıkış kodları

`--json` standart çıktıya deterministik JSON yazar. Sürüm 1'de `schemaVersion`, `subpath` ve `rows` bulunur. Satırlarda `conditions`, `change`, `before` ve `after` yer alır. Her taraf durumu, sıralı izi ve varsa hedefi ya da sorunun konumunu ve nedenini içerir. Konumlar JSON Pointer biçimindedir. `~1` eğik çizgiyi, `~0` yaklaşık işaretini, `""` belge kökünü gösterir. Kullanım hatalarında `schemaVersion` ve `error` döner.

| Kod | Anlamı |
| --- | --- |
| 0 | Yardım veya başarılı karşılaştırma. Varsayılan olarak farklar da bu kodu verir. |
| 1 | Yalnız `--fail-on-change` ile durum ya da hedef değişirse (`outcome`) veya yalnız iz değişirse (`trace-only`). Atlanan anahtarlar da ize dahildir. |
| 2 | Geçersiz argüman, dosya, kodlama, JSON, yinelenen anahtar, boyut veya derinlik aşımı. 3'e göre önceliklidir. |
| 3 | Desteklenmeyen `exports` yapısı, ad, hedef veya değer sayısı. |

`none` sonuç ve izin aynı olduğunu gösterir. Seçilmeyen hedef dizelerindeki değişiklikler görünmeyebilir. Taraflardan biri `invalid` veya `unsupported` ise karşılaştırma `unavailable` olur. Geçerli tarafın izi yine gösterilir.

### Testler ve sınırlar

CLI manifestleri veri olarak okur. Hedef dosyaları açmaz, paket çözümlemez, komut başlatmaz ve ağ isteği yapmaz. Yerel dosya sistemindeki yolları kullanın. Eşlenmiş sürücülerin ve yönlendirilmiş üst klasörlerin tamamını ayırt edemez.

Node **v26.13.1, win32 x64** üzerinde `node --test` ile 12 test geçti. Diferansiyel test bu klasördeki geçici dizinde boş hedef dosyaları olan dört kurgusal paket oluşturur. 21 isteği hem `import.meta.resolve` hem `require.resolve` ile karşılaştırır (42 kontrol), ardından dizini temizler. Test kendi yardımcısını içe aktarır. Hedefler yürütülmez. Model bu örneklerdeki ilgili anahtarlar için `node,import` ve `node,require` profillerini kullanır. API'ler çözümlenen yolu veya hatayı bildirir. İç karar izini göstermezler. Engellenme ve eşleşmeme örneklerinin ikisinde de `ERR_PACKAGE_PATH_NOT_EXPORTED` alındı. Bu ayrım model testlerinde ayrıca denetlenir.

Kabul edilen alt küme Node'dan daha dardır. `unsupported` aracın kapsam sınırını belirtir. Desteklenmeyen biçimler, geçersiz girdiler ve girdi sınırları yalnızca CLI veya model üzerinde test edildi. Bozuk JSON için hata konumu ancak kurulu ayrıştırıcının tanı iletisinden ayırt edilebildiğinde gösterilir.

Diğer platformlar, Node sürümleri, özel yükleyiciler, gerçek paketler ve tüm koşul birleşimleri test edilmedi. Hedefin varlığı, yüklenebilirliği, çalışma zamanı başarısı, bundler veya TypeScript davranışı, ABI ya da semver uyumu ve bütün alt yollar doğrulanmaz. Araç sürüm yayımlama veya uyumluluk kararı vermez.

### İlgili çalışmalar ve katkılar

- [ESModules statik paket denetleyicisi](https://esmodules.com/tools/)
- [The Node Book modül çözümleme laboratuvarı](https://thenodebook.com/labs/module-resolution-inspector)
- [Package Exports Resolver](https://leej.uk/tools/package-exports-resolver)

Fikir, araştırma ve yönlendirme Skydive'a aittir. Uygulama ve testler OpenAI Codex yardımıyla geliştirildi. Kurgusal örnekleri ve belgeleri de Codex oluşturdu.
