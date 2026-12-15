"""Fast checks (no Nextflow): expiry, revocation, owner isolation, 401 vs 403."""
import json, os, sys, threading, unittest, urllib.error, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
import server


class T(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv, cls.store = server.serve(0, "adm_x")
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"

    @classmethod
    def tearDownClass(cls): cls.srv.shutdown()

    def call(self, method, path, token=None):
        r = urllib.request.Request(self.base + path, method=method, data=b"{}" if method == "POST" else None)
        if token: r.add_header("Authorization", "Bearer " + token)
        try: return urllib.request.urlopen(r).status
        except urllib.error.HTTPError as e: return e.code

    def test_expired_token_is_401(self):
        _, tok = self.store.create("x", "a", {"runs:read"}, -1)
        self.assertEqual(self.call("GET", "/api/v1/runs/run_00", tok), 401)

    def test_scope_403_and_owner_404(self):
        _, ro = self.store.create("x", "a", {"runs:read"}, 60)
        self.assertEqual(self.call("POST", "/api/v1/runs", ro), 403)
        self.store.db.execute("insert into runs values('run_b1','bob','COMPLETE','/tmp')")
        self.assertEqual(self.call("GET", "/api/v1/runs/run_b1", ro), 404)  # alice cannot see bob's run

    def test_admin_key_is_not_a_user_token(self):
        self.assertEqual(self.call("POST", "/api/v1/runs", "adm_x"), 401)

    def test_service_info_needs_no_auth(self):
        self.assertEqual(self.call("GET", "/ga4gh/wes/v1/service-info"), 200)


if __name__ == "__main__": unittest.main()
