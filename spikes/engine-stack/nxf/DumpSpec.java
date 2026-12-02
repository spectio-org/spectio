// Dump Nextflow's config spec as JSON lines: core scopes (SpecNode.ROOT) plus every
// ConfigScope extension listed in META-INF/extensions.idx on the classpath, which is how
// nextflow.config.ConfigValidator builds its spec (Plugins.getExtensions(ConfigScope)).
// Run: java -cp <nextflow-X-one.jar>[:<plugin>/classes:<plugin>/lib/*] DumpSpec.java > spec.jsonl
// SpecNode is Nextflow-internal API (nextflow.config.spec), not a public contract.
import java.io.*;
import java.net.URL;
import java.util.*;
import java.lang.reflect.Type;
import nextflow.config.spec.*;

public class DumpSpec {
    static String q(String s) {
        return "\"" + (s == null ? "" : s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").trim()) + "\"";
    }
    static void walk(String path, SpecNode n) {
        if (n instanceof SpecNode.Scope s) {
            System.out.println("{\"path\":" + q(path) + ",\"kind\":\"scope\",\"description\":" + q(s.description()) + "}");
            new TreeMap<>(s.children()).forEach((k, v) -> walk(path.isEmpty() ? k : path + "." + k, v));
        } else if (n instanceof SpecNode.Option o) {
            StringBuilder t = new StringBuilder();
            for (Type x : o.types()) t.append(t.length() == 0 ? "" : "|").append(x.getTypeName());
            System.out.println("{\"path\":" + q(path) + ",\"kind\":\"option\",\"types\":" + q(t.toString()) + ",\"description\":" + q(o.description()) + "}");
        } else if (n instanceof SpecNode.DslOption d) {
            System.out.println("{\"path\":" + q(path) + ",\"kind\":\"dsl\",\"dsl\":" + q(d.dsl().getName()) + ",\"description\":" + q(d.description()) + "}");
        } else if (n instanceof SpecNode.Placeholder p) {
            String ph = path + ".<" + p.placeholderName() + ">";
            System.out.println("{\"path\":" + q(ph) + ",\"kind\":\"placeholder\",\"description\":" + q(p.description()) + "}");
            walk(ph, p.scope());
        }
    }
    @SuppressWarnings("unchecked")
    public static void main(String[] a) throws Exception {
        SpecNode.Scope root = SpecNode.ROOT;
        Map<String, SpecNode> children = new HashMap<>(root.children());
        ClassLoader cl = DumpSpec.class.getClassLoader();
        Enumeration<URL> idx = cl.getResources("META-INF/extensions.idx");
        while (idx.hasMoreElements()) {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(idx.nextElement().openStream()))) {
                for (String line; (line = r.readLine()) != null; ) {
                    line = line.trim();
                    if (line.isEmpty() || line.startsWith("#")) continue;
                    Class<?> c;
                    try { c = Class.forName(line, false, cl); } catch (Throwable e) { continue; }
                    if (!ConfigScope.class.isAssignableFrom(c)) continue;
                    ScopeName sn = c.getAnnotation(ScopeName.class);
                    if (sn == null) continue;
                    var d = c.getAnnotation(nextflow.script.dsl.Description.class);
                    SpecNode.Scope sc = SpecNode.Scope.of((Class<? extends ConfigScope>) c, d != null ? d.value() : "");
                    if (sn.value().isEmpty()) children.putAll(sc.children()); else children.put(sn.value(), sc);
                }
            }
        }
        walk("", new SpecNode.Scope("", children));
    }
}
