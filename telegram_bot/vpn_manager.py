#!/usr/bin/env python3
"""
VPN Manager Module - مدیریت VPN با v2ray برای تانل کردن کل سرور
"""

import os
import sys
import json
import asyncio
import subprocess
import logging
import re
import time
from pathlib import Path
from typing import Optional, List, Tuple, Dict

logger = logging.getLogger(__name__)

# ---- مسیرها ----
BASE_DIR = Path(__file__).resolve().parent
CONFIGS_DIR = BASE_DIR / "vpn_configs"
ACTIVE_CONFIG_FILE = BASE_DIR / "vpn_active.json"

def get_v2ray_bin() -> str:
    """پیدا کردن یا دانلود خودکار xray/v2ray در صورت عدم وجود"""
    import shutil
    candidates = [
        "/usr/local/bin/xray",
        "/usr/local/bin/v2ray",
        "/usr/bin/xray",
        "/usr/bin/v2ray",
        str(BASE_DIR / "bin" / "xray"),
        "xray",
        "v2ray",
    ]
    for path in candidates:
        found = shutil.which(path)
        if found and os.access(found, os.X_OK):
            try:
                if not Path("/usr/local/bin/xray").exists():
                    os.symlink(found, "/usr/local/bin/xray")
                if not Path("/usr/local/bin/v2ray").exists():
                    os.symlink(found, "/usr/local/bin/v2ray")
            except Exception:
                pass
            return found
        p = Path(path)
        if p.is_file():
            try:
                if not os.access(p, os.X_OK):
                    p.chmod(0o755)
                resolved = str(p.resolve())
                if not Path("/usr/local/bin/xray").exists():
                    os.symlink(resolved, "/usr/local/bin/xray")
                if not Path("/usr/local/bin/v2ray").exists():
                    os.symlink(resolved, "/usr/local/bin/v2ray")
                return resolved
            except Exception:
                return str(p.resolve())

    # دانلود خودکار ایمن در برابر اجرای همزمان (Concurrency-safe)
    try:
        bin_dir = BASE_DIR / "bin"
        bin_dir.mkdir(parents=True, exist_ok=True)
        xray_path = bin_dir / "xray"
        if xray_path.is_file() and xray_path.stat().st_size > 1_000_000:
            xray_path.chmod(0o755)
            return str(xray_path.resolve())

        import platform
        import urllib.request
        import zipfile
        logger.info("Downloading Xray-core automatically...")
        tmp_extract_dir = bin_dir / f"tmp_{os.getpid()}_{int(time.time() * 1000)}"
        tmp_extract_dir.mkdir(parents=True, exist_ok=True)
        zip_path = tmp_extract_dir / "xray.zip"

        machine = platform.machine().lower()
        xray_arch = "arm64-v8a" if machine in ("aarch64", "arm64") else "64"
        xray_urls = [
            f"https://github.com/XTLS/Xray-core/releases/download/v26.6.27/Xray-linux-{xray_arch}.zip",
            f"https://github.com/XTLS/Xray-core/releases/download/v26.3.27/Xray-linux-{xray_arch}.zip",
            f"https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-{xray_arch}.zip",
        ]
        downloaded = False
        for url in xray_urls:
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=30) as resp, open(zip_path, "wb") as out_f:
                    shutil.copyfileobj(resp, out_f)
                downloaded = True
                break
            except Exception:
                continue
        if not downloaded:
            raise RuntimeError("Failed to download Xray-core from GitHub releases")

        with zipfile.ZipFile(zip_path, 'r') as zip_ref:
            zip_ref.extractall(tmp_extract_dir)

        extracted_xray = tmp_extract_dir / "xray"
        if extracted_xray.is_file():
            extracted_xray.chmod(0o755)
            shutil.move(str(extracted_xray), str(xray_path))
        for dat_name in ("geoip.dat", "geosite.dat"):
            dat_file = tmp_extract_dir / dat_name
            if dat_file.is_file():
                shutil.move(str(dat_file), str(bin_dir / dat_name))
                try:
                    shutil.copy2(str(bin_dir / dat_name), f"/usr/local/bin/{dat_name}")
                except Exception:
                    pass

        shutil.rmtree(tmp_extract_dir, ignore_errors=True)
        xray_path.chmod(0o755)
        resolved_xray = str(xray_path.resolve())
        for link_target in ("/usr/local/bin/xray", "/usr/local/bin/v2ray", "/usr/bin/xray", "/usr/bin/v2ray"):
            try:
                t = Path(link_target)
                if not t.exists():
                    os.symlink(resolved_xray, link_target)
            except Exception:
                pass
        return resolved_xray
    except Exception as e:
        logger.error(f"Auto-download xray failed: {e}")
        if (BASE_DIR / "bin" / "xray").is_file():
            return str((BASE_DIR / "bin" / "xray").resolve())
        return "/usr/local/bin/xray"


_XRAY_FLAT_SETTINGS_CACHE: Dict[str, bool] = {}
_YTDLP_DOWNLOAD_LOCK = None


def _get_ytdlp_lock():
    global _YTDLP_DOWNLOAD_LOCK
    if _YTDLP_DOWNLOAD_LOCK is None:
        import threading
        _YTDLP_DOWNLOAD_LOCK = threading.Lock()
    return _YTDLP_DOWNLOAD_LOCK


def get_ytdlp_cmd() -> List[str]:
    """پیدا کردن yt-dlp یا دانلود خودکار نسخه standalone در صورت عدم وجود"""
    import shutil
    import importlib.util

    found_bin = shutil.which("yt-dlp")
    if found_bin and os.access(found_bin, os.X_OK):
        return [found_bin]

    for cand in ("/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp", str(BASE_DIR / "bin" / "yt-dlp")):
        p = Path(cand)
        if p.is_file() and p.stat().st_size > 100_000:
            try:
                if not os.access(p, os.X_OK):
                    p.chmod(0o755)
            except Exception:
                pass
            return [sys.executable, str(p.resolve())]

    if importlib.util.find_spec("yt_dlp") is not None:
        return [sys.executable, "-m", "yt_dlp"]

    lock = _get_ytdlp_lock()
    with lock:
        local_bin = BASE_DIR / "bin" / "yt-dlp"
        if local_bin.is_file() and local_bin.stat().st_size > 100_000:
            return [sys.executable, str(local_bin.resolve())]

        try:
            import urllib.request
            local_bin.parent.mkdir(parents=True, exist_ok=True)
            tmp_file = local_bin.parent / f"yt-dlp.tmp.{os.getpid()}.{int(time.time() * 1000)}"
            req = urllib.request.Request(
                "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
                headers={"User-Agent": "Mozilla/5.0"},
            )
            with urllib.request.urlopen(req, timeout=45) as resp, open(tmp_file, "wb") as out_f:
                shutil.copyfileobj(resp, out_f)
            tmp_file.chmod(0o755)
            shutil.move(str(tmp_file), str(local_bin))
            try:
                if not Path("/usr/local/bin/yt-dlp").exists():
                    os.symlink(str(local_bin.resolve()), "/usr/local/bin/yt-dlp")
            except Exception:
                pass
            return [sys.executable, str(local_bin.resolve())]
        except Exception as e:
            logger.error(f"Auto-download yt-dlp failed: {e}")
            return [sys.executable, "-m", "yt_dlp"]


def uses_flat_outbound_settings(v2ray_bin: Optional[str] = None) -> bool:
    """Xray 26.7+ removed settings.vnext / settings.servers in favor of flat settings."""
    bin_path = v2ray_bin or get_v2ray_bin()
    if bin_path in _XRAY_FLAT_SETTINGS_CACHE:
        return _XRAY_FLAT_SETTINGS_CACHE[bin_path]
    is_flat = False
    try:
        res = subprocess.run(
            [bin_path, "version"],
            capture_output=True,
            text=True,
            timeout=3,
        )
        out = (res.stdout or "") + "\n" + (res.stderr or "")
        m = re.search(r"Xray\s+(\d+)\.(\d+)", out, re.IGNORECASE)
        if m:
            major, minor = int(m.group(1)), int(m.group(2))
            if major > 26 or (major == 26 and minor >= 7):
                is_flat = True
    except Exception:
        pass
    _XRAY_FLAT_SETTINGS_CACHE[bin_path] = is_flat
    return is_flat

# ---- مدل داده کانفیگ ----
def _default_store() -> dict:
    return {"configs": [], "active_index": None, "enabled": False}


class VPNManager:
    """مدیریت کانفیگ‌های V2Ray و تانل کردن کل سرور"""

    def __init__(self):
        CONFIGS_DIR.mkdir(exist_ok=True)
        self._store: dict = self._load_store()
        self._process: Optional[asyncio.subprocess.Process] = None

    # ------------------------------------------------------------------
    # ذخیره / بارگذاری
    # ------------------------------------------------------------------
    def _load_store(self) -> dict:
        if ACTIVE_CONFIG_FILE.exists():
            try:
                with open(ACTIVE_CONFIG_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    # مطمئن شو همه کلیدها هستند
                    for k, v in _default_store().items():
                        data.setdefault(k, v)
                    return data
            except Exception:
                pass
        return _default_store()

    def _save_store(self):
        try:
            with open(ACTIVE_CONFIG_FILE, "w", encoding="utf-8") as f:
                json.dump(self._store, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.error(f"VPNManager save error: {e}")

    # ------------------------------------------------------------------
    # مدیریت کانفیگ
    # ------------------------------------------------------------------
    @staticmethod
    def extract_name_from_link(link: str) -> str:
        """استخراج نام از fragment لینک (بخش # انتها)"""
        from urllib.parse import urlparse, unquote
        link = link.strip()
        try:
            parsed = urlparse(link)
            if parsed.fragment:
                name = unquote(parsed.fragment).strip()
                if name:
                    return name
        except Exception:
            pass
        # fallback: آدرس:پورت
        try:
            parsed = urlparse(link)
            host = parsed.hostname or ""
            port = parsed.port or ""
            if host:
                return f"{host}:{port}" if port else host
        except Exception:
            pass
        return link[:40]

    @staticmethod
    def split_links(text: str) -> List[str]:
        """
        جدا کردن چند لینک از یک متن یا رمزگشایی فایل NPV Tunnel (.npvt).
        هر لینک با پروتکل‌های شناخته‌شده شروع می‌شه.
        """
        import re
        stripped = text.strip()

        # بررسی فرمت NPV Tunnel (.npvt)
        if "NPVT1" in stripped or (stripped.count(",") >= 1 and not stripped.startswith("{") and not stripped.startswith("[") and not stripped.startswith("vless://") and not stripped.startswith("vmess://")):
            try:
                import sys
                from pathlib import Path
                root_dir = Path(__file__).resolve().parent.parent
                scripts_dir = str(root_dir / "scripts")
                if scripts_dir not in sys.path:
                    sys.path.insert(0, scripts_dir)
                import npvt_parser
                npvt_links = npvt_parser.parse_npvt_data(stripped)
                if npvt_links:
                    return npvt_links
            except Exception:
                pass

        # پیدا کردن همه لینک‌های شناخته‌شده
        pattern = r'((?:vmess|vless|trojan|ss)://[^\s\r\n]*)'
        links = re.findall(pattern, text)
        # اگر لینکی پیدا نشد ولی متن JSON بود، کل متن رو برگردون
        if not links and stripped.startswith("{"):
            return [stripped]
        return [l.strip() for l in links if l.strip()]

    def add_config(self, config_str: str, name: str = "") -> Tuple[bool, str]:
        """اضافه کردن یک کانفیگ جدید — نام خودکار از fragment استخراج میشه"""
        config_str = config_str.strip()
        # اگر نام دستی نداده شد، از لینک بخون
        if not name:
            name = self.extract_name_from_link(config_str)
        name = name.strip() or config_str[:30]

        # اگر اسم تکراری بود، یه شماره اضافه کن
        base_name = name
        counter = 1
        existing_names = {c["name"] for c in self._store["configs"]}
        while name in existing_names:
            name = f"{base_name} ({counter})"
            counter += 1

        entry = {"name": name, "config": config_str}
        self._store["configs"].append(entry)
        self._save_store()
        return True, f"✅ کانفیگ «{name}» اضافه شد."

    def add_configs_bulk(self, text: str) -> Tuple[int, int, List[str]]:
        """
        اضافه کردن چند کانفیگ از یک متن.
        Returns: (موفق, ناموفق, لیست پیام‌ها)
        """
        links = self.split_links(text)
        if not links:
            return 0, 0, ["❌ هیچ لینک معتبری پیدا نشد."]
        ok_count = 0
        fail_count = 0
        messages = []
        for link in links:
            success, msg = self.add_config(link)
            if success:
                ok_count += 1
            else:
                fail_count += 1
            messages.append(msg)
        return ok_count, fail_count, messages

    def delete_config(self, index: int) -> Tuple[bool, str, Optional[Dict]]:
        """حذف کانفیگ با شماره"""
        configs = self._store["configs"]
        if index < 0 or index >= len(configs):
            return False, "❌ شماره کانفیگ معتبر نیست.", None
        item = configs[index]
        name = item["name"]
        deleted_item = {"name": name, "config": item.get("config", "")}
        configs.pop(index)
        # اصلاح active_index بعد از حذف
        ai = self._store["active_index"]
        if ai == index:
            self._store["active_index"] = None
            self._store["enabled"] = False
        elif ai is not None and ai > index:
            self._store["active_index"] = ai - 1
        self._save_store()
        return True, f"✅ کانفیگ «{name}» حذف شد.", deleted_item

    def delete_configs_bulk(self, indices: List[int]) -> Tuple[int, str, List[Dict]]:
        """حذف گروهی کانفیگ‌ها با لیست نمایه‌ها"""
        configs = self._store["configs"]
        sorted_indices = sorted(set(indices), reverse=True)
        deleted_count = 0
        deleted_items = []
        ai = self._store.get("active_index")

        for idx in sorted_indices:
            if 0 <= idx < len(configs):
                item = configs[idx]
                deleted_items.append({"name": item.get("name", ""), "config": item.get("config", "")})
                configs.pop(idx)
                deleted_count += 1
                if ai == idx:
                    ai = None
                elif ai is not None and ai > idx:
                    ai -= 1

        self._store["active_index"] = ai
        if ai is None:
            self._store["enabled"] = False

        self._save_store()
        return deleted_count, f"✅ تعداد {deleted_count} کانفیگ با موفقیت حذف شد.", deleted_items

    def list_configs(self) -> List[Dict]:
        return self._store["configs"]

    def get_config(self, index: int) -> Optional[Dict]:
        configs = self._store["configs"]
        if 0 <= index < len(configs):
            return configs[index]
        return None

    async def set_active(self, index: int) -> Tuple[bool, str]:
        configs = self._store["configs"]
        if index < 0 or index >= len(configs):
            return False, "❌ شماره کانفیگ معتبر نیست."

        cfg_name = configs[index].get("name", f"Config {index + 1}")
        was_running = self.is_running() or bool(self._store.get("enabled", False))

        self._store["active_index"] = index
        self._save_store()

        if was_running:
            # خاموش کردن وی‌پی‌ان و روشن کردن مجدد با کانفیگ سرور جدید
            await self.disable_vpn()
            await asyncio.sleep(0.5)
            ok, msg = await self.enable_vpn()
            if ok:
                return True, f"✅ سرور «{cfg_name}» انتخاب شد و VPN به‌صورت خودکار با سرور جدید راه‌اندازی و روشن گردید."
            else:
                return False, f"⚠️ سرور «{cfg_name}» انتخاب شد اما راه‌اندازی مجدد با سرور جدید با خطا مواجه شد:\n{msg}"

        return True, f"✅ کانفیگ «{cfg_name}» به عنوان فعال انتخاب شد."


    # ------------------------------------------------------------------
    # تست کانفیگ
    # ------------------------------------------------------------------

    async def _run_v2ray_for_test(self, index: int) -> Tuple[Optional[asyncio.subprocess.Process], int, Optional[str]]:
        """
        v2ray رو برای کانفیگ index اجرا کن و پورت موقت رو برگردون.
        Returns: (process, port, error_msg)
        """
        cfg = self.get_config(index)
        if not cfg:
            return None, 0, "❌ کانفیگ پیدا نشد"

        config_json = self._build_v2ray_json(cfg["config"])
        if config_json is None:
            return None, 0, "❌ فرمت کانفیگ نامعتبر"

        test_port = 10900 + index
        test_cfg = json.loads(json.dumps(config_json))
        test_cfg["inbounds"] = [
            {
                "port": test_port,
                "listen": "127.0.0.1",
                "protocol": "socks",
                "settings": {
                    "auth": "noauth",
                    "udp": True,
                },
                "tag": f"socks-test-{test_port}"
            }
        ]

        tmp_path = CONFIGS_DIR / f"test_{index}.json"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(test_cfg, f)
        except Exception as e:
            return None, 0, f"❌ خطا در نوشتن فایل: {e}"

        try:
            v2ray_bin = get_v2ray_bin()
            proc = await asyncio.create_subprocess_exec(
                v2ray_bin, "run", "-config", str(tmp_path),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            # بررسی crash سریع (1 ثانیه)
            try:
                await asyncio.wait_for(proc.wait(), timeout=1.0)
                stdout_out = (await proc.stdout.read()).decode("utf-8", errors="ignore") if proc.stdout else ""
                stderr_out = (await proc.stderr.read()).decode("utf-8", errors="ignore") if proc.stderr else ""
                combined_err = self._extract_xray_error(stdout_out, stderr_out)
                return None, 0, f"❌ v2ray crash کرد: {combined_err[:240]}"
            except asyncio.TimeoutError:
                pass  # هنوز در حال اجراست

            await asyncio.sleep(0.5)

            if proc.returncode is not None:
                stdout_out = (await proc.stdout.read()).decode("utf-8", errors="ignore") if proc.stdout else ""
                stderr_out = (await proc.stderr.read()).decode("utf-8", errors="ignore") if proc.stderr else ""
                combined_err = self._extract_xray_error(stdout_out, stderr_out)
                return None, 0, f"❌ v2ray crash کرد: {combined_err[:240]}"

            # بررسی listen بودن پورت
            import socket as _socket
            try:
                with _socket.create_connection(("127.0.0.1", test_port), timeout=2.0):
                    pass
            except Exception:
                proc.terminate()
                return None, 0, f"❌ پروکسی روی پورت {test_port} listen نکرد (کانفیگ نامعتبر یا سرور قطع است)"

            return proc, test_port, None

        except FileNotFoundError:
            return None, 0, "❌ v2ray نصب نیست"
        except Exception as e:
            return None, 0, f"❌ خطا: {e}"
        finally:
            if tmp_path.exists():
                tmp_path.unlink()

    @staticmethod
    def _extract_xray_error(stdout_out: str, stderr_out: str) -> str:
        combined = "\n".join(part.strip() for part in (stderr_out, stdout_out) if part and part.strip())
        if not combined:
            return "خروجی خطا خالی است"
        for line in reversed(combined.splitlines()):
            if "failed to start" in line.lower() or "error" in line.lower():
                return line.strip()
        lines = [l.strip() for l in combined.splitlines() if l.strip()]
        return lines[-1] if lines else combined

    async def _kill_test_proc(self, proc: Optional[asyncio.subprocess.Process]):
        """پروسه تست رو خاموش کن"""
        if proc and proc.returncode is None:
            try:
                proc.terminate()
                await asyncio.wait_for(proc.wait(), timeout=3)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

    async def _measure_ping(self, proxy_port: int) -> Optional[float]:
        """پینگ TTFB از طریق پروکسی با socks5-hostname"""
        for target in [
            "https://www.google.com/generate_204",
            "http://www.gstatic.com/generate_204",
            "http://connectivitycheck.gstatic.com/generate_204",
            "https://1.1.1.1/cdn-cgi/trace",
            "https://httpbin.org/ip",
        ]:
            try:
                p = await asyncio.create_subprocess_exec(
                    "curl", "-s", "-o", "/dev/null", "-w", "%{time_starttransfer}",
                    "--socks5-hostname", f"127.0.0.1:{proxy_port}",
                    "--connect-timeout", "3", "--max-time", "4", target,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                )
                out, _ = await asyncio.wait_for(p.communicate(), timeout=5)
                val = out.decode().strip()
                if val:
                    ms = round(float(val) * 1000, 1)
                    if ms >= 1.0:
                        return ms
            except Exception:
                pass
        return None

    async def _measure_download(self, proxy_port: int) -> Optional[float]:
        """سرعت دانلود Mbps از طریق پروکسی — Cloudflare"""
        try:
            p = await asyncio.create_subprocess_exec(
                "curl", "-s", "-o", "/dev/null", "-w", "%{speed_download}",
                "--socks5-hostname", f"127.0.0.1:{proxy_port}",
                "--connect-timeout", "4", "--max-time", "6",
                "https://speed.cloudflare.com/__down?bytes=1000000",
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            )
            out, _ = await asyncio.wait_for(p.communicate(), timeout=8)
            val = out.decode().strip()
            if val:
                speed = float(val)
                if speed > 0:
                    return round(speed * 8 / 1_000_000, 2)
        except Exception:
            pass
        return None

    async def _measure_upload(self, proxy_port: int) -> Optional[float]:
        """سرعت آپلود Mbps از طریق پروکسی — از Cloudflare speed test"""
        tmp = CONFIGS_DIR / f"_up_{proxy_port}.bin"
        try:
            with open(tmp, "wb") as f:
                f.write(os.urandom(256 * 1024))
            p = await asyncio.create_subprocess_exec(
                "curl", "-s", "-o", "/dev/null", "-w", "%{speed_upload}",
                "--socks5-hostname", f"127.0.0.1:{proxy_port}",
                "--connect-timeout", "4", "--max-time", "6",
                "-X", "POST",
                "--data-binary", f"@{tmp}",
                "-H", "Content-Type: application/octet-stream",
                "https://speed.cloudflare.com/__up",
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            )
            out, _ = await asyncio.wait_for(p.communicate(), timeout=8)
            val = out.decode().strip()
            if val:
                speed = float(val)
                if speed > 0:
                    return round(speed * 8 / 1_000_000, 2)
        except Exception:
            pass
        finally:
            if tmp.exists():
                tmp.unlink()
        return None

    async def _measure_speedtest(self, proxy_port: int) -> Dict:
        pass  # حذف شد

    def _format_test_result(self, name: str, ping: Optional[float], dl: Optional[float], ul: Optional[float]) -> Tuple[bool, str]:
        """فرمت‌بندی نتیجه تست — اگه هر متریک timeout خورد ❌ نشون بده"""
        ping_str = f"📶 پینگ: {ping} ms"   if ping is not None else "📶 پینگ: ❌ timeout"
        dl_str   = f"⬇️ دانلود: {dl} Mbps" if dl   is not None else "⬇️ دانلود: ❌ timeout"
        ul_str   = f"⬆️ آپلود: {ul} Mbps"  if ul   is not None else "⬆️ آپلود: ❌ timeout"
        all_ok = (ping is not None and dl is not None and ul is not None)
        icon = "✅" if all_ok else "⚠️"
        lines = [f"{icon} «{name}»", ping_str, dl_str, ul_str]
        return all_ok, "\n".join(lines)

    async def test_ping(self, index: int) -> Tuple[bool, str, Optional[float]]:
        """تست فقط پینگ یک کانفیگ"""
        cfg = self.get_config(index)
        if not cfg:
            return False, "❌ کانفیگ پیدا نشد.", None

        proc, port, err = await self._run_v2ray_for_test(index)
        if err:
            return False, err, None

        try:
            ping = await self._measure_ping(port)
            if ping is not None:
                return True, f"📶 پینگ: {ping} ms", ping
            else:
                return False, "📶 پینگ: ❌ timeout", None
        finally:
            await self._kill_test_proc(proc)

    async def test_speed(self, index: int, ping_val: Optional[float] = None) -> Tuple[bool, str]:
        """تست سرعت (دانلود + آپلود) یک کانفیگ"""
        cfg = self.get_config(index)
        if not cfg:
            return False, "❌ کانفیگ پیدا نشد."

        proc, port, err = await self._run_v2ray_for_test(index)
        if err:
            return False, err

        try:
            if ping_val is None:
                ping_val = await self._measure_ping(port)
            dl = await self._measure_download(port)
            ul = await self._measure_upload(port)
            return self._format_test_result(cfg["name"], ping_val, dl, ul)
        finally:
            await self._kill_test_proc(proc)

    async def test_config(self, index: int) -> Tuple[bool, str]:
        """تست کامل یک کانفیگ: پینگ + دانلود + آپلود"""
        cfg = self.get_config(index)
        if not cfg:
            return False, "❌ کانفیگ پیدا نشد."

        proc, port, err = await self._run_v2ray_for_test(index)
        if err:
            return False, err

        try:
            ping = await self._measure_ping(port)
            dl   = await self._measure_download(port)
            ul   = await self._measure_upload(port)
            return self._format_test_result(cfg["name"], ping, dl, ul)
        finally:
            await self._kill_test_proc(proc)

    async def test_ytdlp(self, index: int, video_url: str = "https://youtu.be/bL7rIsAt0P0?is=xZiN13Z4w_6M877R") -> Tuple[bool, str, Dict]:
        """تست اتصال و دانلود yt-dlp از یوتیوب با کیفیت پایین و PO Token جهت سنجش بات نشدن IP"""
        cfg = self.get_config(index)
        if not cfg:
            return False, "❌ کانفیگ پیدا نشد.", {}

        proc, port, err = await self._run_v2ray_for_test(index)
        if err:
            return False, f"❌ خطا در راه‌اندازی v2ray برای تست: {err}", {"log": str(err)}

        out_file = CONFIGS_DIR / f"_yt_test_{port}.mp4"
        if out_file.exists():
            try:
                out_file.unlink()
            except Exception:
                pass

        p = None
        try:
            # -------------------------------------------------------------
            # فاز ۱: تست سبک و فوق‌العاده سریع اتصال به یوتیوب با curl (Pre-Check)
            # هدف: جلوگیری از مصرف شدید CPU و RAM ناشی از اجرای بی‌دلیل yt-dlp روی کانفیگ‌های قطع یا فیلتر
            # -------------------------------------------------------------
            pre_ok = False
            pre_code = ""
            try:
                p_pre = await asyncio.create_subprocess_exec(
                    "curl", "-s", "-o", "/dev/null", "-w", "%{http_code}",
                    "--socks5-hostname", f"127.0.0.1:{port}",
                    "--connect-timeout", "3",
                    "--max-time", "4",
                    "https://www.youtube.com/generate_204",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE
                )
                out_c, _ = await asyncio.wait_for(p_pre.communicate(), timeout=4.5)
                pre_code = out_c.decode("utf-8", errors="ignore").strip()
                if pre_code in ("204", "200", "302"):
                    pre_ok = True
                elif pre_code == "429":
                    return False, "🚫 آی‌پی این کانفیگ توسط یوتیوب محدود یا بلاک شده است (HTTP 429 Too Many Requests / Bot Blocked)", {
                        "bot_detected": True,
                        "precheck": True,
                        "log": "HTTP 429: Too Many Requests received from YouTube generate_204 (IP Bot Blocked)."
                    }
                elif pre_code in ("403", "400", "405"):
                    pre_ok = True
            except Exception:
                pass

            if not pre_ok:
                # یک تلاش سریع به www.google.com جهت اطمینان از سلامت کلی پروکسی
                google_ok = False
                try:
                    p_pre2 = await asyncio.create_subprocess_exec(
                        "curl", "-s", "-o", "/dev/null", "-w", "%{http_code}",
                        "--socks5-hostname", f"127.0.0.1:{port}",
                        "--connect-timeout", "2.5",
                        "--max-time", "3",
                        "https://www.google.com/generate_204",
                        stdout=asyncio.subprocess.PIPE,
                        stderr=asyncio.subprocess.PIPE
                    )
                    out_g, _ = await asyncio.wait_for(p_pre2.communicate(), timeout=3.5)
                    g_code = out_g.decode("utf-8", errors="ignore").strip()
                    if g_code in ("204", "200"):
                        google_ok = True
                except Exception:
                    pass

                if not google_ok:
                    return False, "❌ عدم اتصال به سرورهای یوتیوب (پروکسی متصل نشد یا قطع است)", {
                        "bot_detected": False,
                        "precheck": True,
                        "log": f"Pre-check connection failed (HTTP {pre_code or 'no response'}). Proxy failed to establish connection to YouTube."
                    }

            # -------------------------------------------------------------
            # فاز ۲: اجرای سبک yt-dlp با کمترین سربار حافظه و پردازنده
            # -------------------------------------------------------------
            import shutil
            ytdlp_cmd = await asyncio.to_thread(get_ytdlp_cmd)

            cmd = ytdlp_cmd + [
                "--proxy", f"socks5://127.0.0.1:{port}",
                "-f", "worst/b/worstvideo+worstaudio",
                "--max-filesize", "250k",
                "--concurrent-fragments", "1",
                "--no-playlist",
                "--no-part",
                "--no-cache-dir",
                "--no-mtime",
                "--socket-timeout", "5",
                "--retries", "1",
                "--fragment-retries", "1",
                "--downloader-args", "ffmpeg_i:-threads 1",
                "-o", str(out_file),
            ]
            node_bin = shutil.which("node")
            if node_bin:
                cmd.extend(["--js-runtimes", f"node:{node_bin}"])
            cmd.append(video_url.strip() or "https://youtu.be/bL7rIsAt0P0?is=xZiN13Z4w_6M877R")

            env = os.environ.copy()
            env["PYTHONDONTWRITEBYTECODE"] = "1"
            env["NODE_OPTIONS"] = "--max-old-space-size=64"

            t_start = time.time()
            p = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env=env
            )

            try:
                stdout, stderr = await asyncio.wait_for(p.communicate(), timeout=15)
                elapsed_sec = max(0.05, time.time() - t_start)
                stdout_str = stdout.decode("utf-8", errors="ignore")
                stderr_str = stderr.decode("utf-8", errors="ignore")
                log_combined = (stdout_str + "\n" + stderr_str).strip()
                log_norm = log_combined.replace("’", "'").replace("‘", "'").lower()

                # Check if any fragments/files were written to disk
                yt_files = list(CONFIGS_DIR.glob(f"_yt_test_{port}*"))
                total_bytes = sum(f.stat().st_size for f in yt_files if f.is_file())
                has_downloaded_data = total_bytes > 0 or out_file.exists()

                is_bot = any(kw in log_norm for kw in [
                    "sign in to confirm you're not a bot",
                    "confirm you're not a bot",
                    "bot detection",
                    "429: too many requests",
                    "429 too many requests",
                    "confirm you are not a robot",
                    "use --cookies",
                    "robot"
                ]) and not has_downloaded_data

                if is_bot:
                    return False, "🚫 آی‌پی این کانفیگ توسط یوتیوب به عنوان بات شناسایی شده است! (YouTube Bot Blocked)", {
                        "bot_detected": True,
                        "log": log_combined
                    }

                max_size_reached = "larger than max-filesize" in log_norm or "aborting download" in log_norm
                if has_downloaded_data or max_size_reached or (p.returncode == 0 and "ERROR:" not in stderr_str):
                    # Measure download speed
                    speed_kbps = 0.0
                    speed_match = re.search(r"at\s+([\d\.]+)\s*([kKmMgGtT]i?B/s)", log_combined)
                    if speed_match:
                        try:
                            s_val = float(speed_match.group(1))
                            s_unit = speed_match.group(2).lower()
                            if "g" in s_unit:
                                speed_kbps = s_val * 1024.0 * 1024.0
                            elif "m" in s_unit:
                                speed_kbps = s_val * 1024.0
                            elif "k" in s_unit:
                                speed_kbps = s_val
                            else:
                                speed_kbps = s_val / 1024.0
                        except Exception:
                            pass

                    eff_bytes = total_bytes if total_bytes > 0 else (250.0 * 1024.0)
                    if speed_kbps <= 0:
                        speed_kbps = (eff_bytes / 1024.0) / max(0.1, elapsed_sec)

                    speed_kbps = round(speed_kbps, 1)
                    speed_mbps = round((speed_kbps * 8.0) / 1000.0, 2)
                    size_kb = round(total_bytes / 1024.0, 1) if total_bytes > 0 else 250.0

                    if speed_mbps >= 1.0:
                        speed_display = f"{round(speed_mbps, 1)} Mbps ({round(speed_kbps / 1024.0, 2)} MB/s)"
                    else:
                        speed_display = f"{round(speed_kbps, 0)} KB/s ({round(speed_mbps, 2)} Mbps)"

                    return True, f"▶️ دانلود موفق یوتیوب ({size_kb} KB در {round(elapsed_sec, 1)} ثانیه) | ⚡ سرعت دانلود: {speed_display}\nآی‌پی کانفیگ «{cfg['name']}» توسط یوتیوب تمیز است.", {
                        "bot_detected": False,
                        "downloaded": True,
                        "size_kb": size_kb,
                        "speed_kbps": speed_kbps,
                        "speed_mbps": speed_mbps,
                        "speed_display": speed_display,
                        "elapsed_sec": round(elapsed_sec, 2),
                        "log": log_combined
                    }
                else:
                    # Extract error lines clearly
                    err_lines = []
                    for line in log_combined.splitlines():
                        line_s = line.strip()
                        if line_s and ("error" in line_s.lower() or "warning" in line_s.lower() or "unable" in line_s.lower() or "failed" in line_s.lower() or "refused" in line_s.lower() or "exception" in line_s.lower()):
                            err_lines.append(line_s)

                    if err_lines:
                        err_msg = " | ".join(err_lines[-3:])
                    else:
                        non_empty = [l.strip() for l in log_combined.splitlines() if l.strip()]
                        err_msg = " | ".join(non_empty[-2:]) if non_empty else "هیچ خروجی از yt-dlp دریافت نشد"

                    return False, f"❌ تست yt-dlp ناموفق: {err_msg}", {
                        "bot_detected": False,
                        "log": log_combined
                    }

            except asyncio.TimeoutError:
                out_p, err_p = b"", b""
                try:
                    if p:
                        p.kill()
                        out_p, err_p = await p.communicate()
                except Exception:
                    pass
                partial_log = ((out_p.decode("utf-8", errors="ignore") if out_p else "") + "\n" + (err_p.decode("utf-8", errors="ignore") if err_p else "")).strip()
                return False, "⏰ زمان پاسخ‌دهی کانفیگ پایان یافت (Timeout 15s - سرعت سرور پایین است یا پروکسی متصل نشد)", {
                    "bot_detected": False,
                    "log": partial_log or "Timeout error after 15 seconds. Proxy server did not respond or connection was too slow."
                }

        except Exception as e:
            return False, f"❌ خطا در اجرای تست yt-dlp: {e}", {
                "bot_detected": False,
                "log": f"Exception in test_ytdlp: {e}"
            }
        finally:
            if p and p.returncode is None:
                try:
                    p.kill()
                    await asyncio.wait_for(p.wait(), timeout=1.0)
                except Exception:
                    pass
            for tf in CONFIGS_DIR.glob(f"_yt_test_{port}*"):
                try:
                    tf.unlink()
                except Exception:
                    pass
            await self._kill_test_proc(proc)
            import gc
            gc.collect()

    async def test_all_configs(self) -> List[Tuple[int, str, bool, str]]:
        """
        تست همه کانفیگ‌ها:
        - مرحله ۱: راه‌اندازی v2ray + پینگ → موازی
        - مرحله ۲: دانلود → سری
        - مرحله ۳: آپلود → سری
        """
        configs = self._store["configs"]
        if not configs:
            return []

        # اطمینان از آماده بودن باینری xray/v2ray قبل از اجرای موازی
        get_v2ray_bin()

        n = len(configs)

        # ---- مرحله ۱: پینگ موازی با کنترل حداکثر همزمانی جهت جلوگیری از اشغال رم و پردازنده ----
        sem = asyncio.Semaphore(4)
        async def start_and_ping(i: int):
            async with sem:
                proc, port, err = await self._run_v2ray_for_test(i)
                if err:
                    return i, None, None, None, err, None
                ping = await self._measure_ping(port)
                return i, proc, port, ping, None, None

        ping_outcomes = await asyncio.gather(*[start_and_ping(i) for i in range(n)], return_exceptions=True)

        procs  = [None] * n
        ports  = [0]    * n
        pings  = [None] * n
        errors = [None] * n

        for outcome in ping_outcomes:
            if isinstance(outcome, Exception):
                continue
            i, proc, port, ping, err, _ = outcome
            procs[i]  = proc
            ports[i]  = port
            pings[i]  = ping
            errors[i] = err

        # ---- مرحله ۲: دانلود سری ----
        downloads = [None] * n
        for i in range(n):
            if errors[i] is None and procs[i] is not None:
                downloads[i] = await self._measure_download(ports[i])

        # ---- مرحله ۳: آپلود سری ----
        uploads = [None] * n
        for i in range(n):
            if errors[i] is None and procs[i] is not None:
                uploads[i] = await self._measure_upload(ports[i])

        # ---- خاموش کردن همه v2ray ها ----
        await asyncio.gather(*[self._kill_test_proc(procs[i]) for i in range(n)], return_exceptions=True)

        # ---- نتایج نهایی ----
        final = []
        for i, cfg in enumerate(configs):
            name = cfg["name"]
            if errors[i]:
                final.append((i, name, False, errors[i]))
            else:
                ok, msg = self._format_test_result(name, pings[i], downloads[i], uploads[i])
                final.append((i, name, ok, msg))

        return final

    # ------------------------------------------------------------------
    # روشن / خاموش VPN
    # ------------------------------------------------------------------
    async def enable_vpn(self) -> Tuple[bool, str]:
        """روشن کردن VPN با کانفیگ فعال"""
        ai = self._store.get("active_index")
        if ai is None:
            return False, "❌ هیچ کانفیگ فعالی انتخاب نشده. ابتدا یک کانفیگ انتخاب کنید."
        cfg = self.get_config(ai)
        if not cfg:
            return False, "❌ کانفیگ فعال پیدا نشد."

        config_json = self._build_v2ray_json(cfg["config"])
        if config_json is None:
            return False, "❌ فرمت کانفیگ نامعتبر است."

        # اطمینان از اینکه پروسه قبلی در حال اجرا نباشد
        await self.disable_vpn()

        cfg_path = CONFIGS_DIR / "active.json"
        try:
            with open(cfg_path, "w", encoding="utf-8") as f:
                json.dump(config_json, f)
        except Exception as e:
            return False, f"❌ خطا در نوشتن کانفیگ: {e}"

        try:
            v2ray_bin = get_v2ray_bin()
            log_path = CONFIGS_DIR / "xray.log"
            log_file = open(log_path, "a", encoding="utf-8")
            
            # Start Xray with standard JSON config
            cmd_args = [v2ray_bin, "run", "-c", str(cfg_path), "--format", "json"]
            try:
                proc = subprocess.Popen(
                    cmd_args,
                    stdout=log_file,
                    stderr=log_file,
                    start_new_session=True
                )
            except Exception:
                proc = subprocess.Popen(
                    [v2ray_bin, "run", "-config", str(cfg_path)],
                    stdout=log_file,
                    stderr=log_file,
                    start_new_session=True
                )

            # صبر کوتاه تا بررسی کنیم crash نشده
            await asyncio.sleep(1.5)
            if proc.poll() is not None:
                log_file.close()
                # Fallback to -config if --format json was rejected
                try:
                    log_file = open(log_path, "a", encoding="utf-8")
                    proc = subprocess.Popen(
                        [v2ray_bin, "run", "-config", str(cfg_path)],
                        stdout=log_file,
                        stderr=log_file,
                        start_new_session=True
                    )
                    await asyncio.sleep(1.5)
                except Exception:
                    pass

            if proc.poll() is not None:
                log_file.close()
                err_text = ""
                if log_path.exists():
                    try:
                        with open(log_path, "r", encoding="utf-8") as lf:
                            err_text = lf.read()[-500:]
                    except Exception:
                        pass
                return False, f"❌ v2ray/xray بلافاصله خارج شد (کد {proc.returncode}):\n{err_text}"

            self._store["enabled"] = True
            self._save_store()
            return True, (
                f"✅ VPN روشن شد با کانفیگ «{cfg['name']}» (PID: {proc.pid})\n"
                f"🔌 SOCKS5 proxy: `127.0.0.1:1080` (و `127.0.0.1:10808`)\n"
                f"🔌 HTTP proxy: `127.0.0.1:10809` (و `127.0.0.1:1081`)\n"
                f"💡 همه دستورات، yt-dlp و برنامه‌های پایتون به‌صورت مستقیم و بدون تداخل از VPN عبور می‌کنند."
            )
        except FileNotFoundError:
            return False, "❌ v2ray/xray نصب نیست."
        except Exception as e:
            return False, f"❌ خطا در اجرا: {e}"

    async def disable_vpn(self) -> Tuple[bool, str]:
        """خاموش کردن VPN"""
        msg_parts = []
        try:
            subprocess.run(["pkill", "-9", "-f", "xray"], timeout=5)
            subprocess.run(["pkill", "-9", "-f", "v2ray"], timeout=5)
            msg_parts.append("✅ پروسه xray/v2ray متوقف شد.")
        except Exception as e:
            msg_parts.append(f"⚠️ خطا در توقف پروسه: {e}")

        self._process = None
        self._store["enabled"] = False
        self._save_store()
        return True, "\n".join(msg_parts) if msg_parts else "✅ VPN خاموش شد."

    def is_running(self) -> bool:
        """آیا xray/v2ray در حال اجراست و پورت SOCKS5 یا HTTP واقعاً باز است؟"""
        if not self._store.get("enabled", False):
            return False

        import socket
        process_alive = False
        try:
            r1 = subprocess.run(["pgrep", "-f", "xray"], capture_output=True, text=True, timeout=3)
            r2 = subprocess.run(["pgrep", "-f", "v2ray"], capture_output=True, text=True, timeout=3)
            process_alive = (r1.returncode == 0 or r2.returncode == 0)
        except Exception:
            pass

        if not process_alive:
            return False

        # بررسی اینکه پورت‌های SOCKS5 یا HTTP واقعاً listen هستند
        for port in [1080, 10808, 10809, 1081]:
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1.5):
                    return True
            except Exception:
                pass
        return False

    def status(self) -> str:
        """وضعیت کنونی"""
        running = self.is_running()
        ai = self._store.get("active_index")
        cfg_name = self._store["configs"][ai]["name"] if (ai is not None and ai < len(self._store["configs"])) else "ندارد"
        configs_count = len(self._store["configs"])
        icon = "🟢" if running else "🔴"
        return (
            f"{icon} وضعیت VPN: {'فعال' if running else 'غیرفعال'}\n"
            f"📌 کانفیگ انتخابی: {cfg_name}\n"
            f"📋 تعداد کانفیگ‌ها: {configs_count}"
        )

    def get_logs(self, max_lines: int = 300) -> List[str]:
        """خواندن آخرین خطوط لاگ xray/v2ray"""
        log_path = CONFIGS_DIR / "xray.log"
        if not log_path.exists():
            return []
        try:
            with open(log_path, "r", encoding="utf-8", errors="replace") as f:
                lines = f.readlines()
                return [line.rstrip("\r\n") for line in lines[-max_lines:]]
        except Exception as e:
            return [f"Error reading log: {e}"]

    def clear_logs(self) -> bool:
        """پاکسازی فایل لاگ xray/v2ray"""
        log_path = CONFIGS_DIR / "xray.log"
        try:
            if log_path.exists():
                with open(log_path, "w", encoding="utf-8") as f:
                    f.write("")
            return True
        except Exception:
            return False


    # ------------------------------------------------------------------
    # پارسر کانفیگ
    # ------------------------------------------------------------------
    def _build_v2ray_json(self, raw: str) -> Optional[dict]:
        """
        تبدیل ورودی کاربر به JSON کانفیگ v2ray.
        ورودی می‌تواند:
          - JSON کامل v2ray config باشد
          - لینک vmess://... باشد
          - لینک vless://... باشد  
          - لینک trojan://... باشد
          - لینک ss://... (shadowsocks) باشد
        """
        raw = raw.strip()

        # اگر JSON مستقیم بود
        if raw.startswith("{"):
            try:
                parsed_json = json.loads(raw)
                return self._normalize_config_for_xray(parsed_json)
            except Exception:
                return None

        # لینک vmess
        if raw.startswith("vmess://"):
            return self._vmess_to_json(raw)

        # لینک vless
        if raw.startswith("vless://"):
            return self._vless_to_json(raw)

        # لینک trojan
        if raw.startswith("trojan://"):
            return self._trojan_to_json(raw)

        # لینک ss (Shadowsocks)
        if raw.startswith("ss://"):
            return self._ss_to_json(raw)

        return None

    def _normalize_config_for_xray(self, cfg: dict) -> dict:
        """تبدیل خودکار کانفیگ‌های قدیمی vnext/servers به ساختار flat برای Xray 26+"""
        if not isinstance(cfg, dict) or not uses_flat_outbound_settings():
            return cfg
        normalized = json.loads(json.dumps(cfg))
        for ob in normalized.get("outbounds", []):
            if not isinstance(ob, dict):
                continue
            proto = ob.get("protocol", "")
            settings = ob.get("settings")
            if isinstance(settings, dict):
                if proto in ("vmess", "vless") and isinstance(settings.get("vnext"), list) and settings["vnext"]:
                    node = settings["vnext"][0] or {}
                    flat = {
                        "address": node.get("address", ""),
                        "port": node.get("port", 443),
                    }
                    users = node.get("users") or []
                    if users and isinstance(users[0], dict):
                        for k, v in users[0].items():
                            flat[k] = v
                    ob["settings"] = flat
                elif proto in ("trojan", "shadowsocks") and isinstance(settings.get("servers"), list) and settings["servers"]:
                    srv = settings["servers"][0] or {}
                    ob["settings"] = dict(srv)

            stream = ob.get("streamSettings")
            if isinstance(stream, dict):
                ws = stream.get("wsSettings")
                if isinstance(ws, dict):
                    headers = ws.get("headers")
                    if isinstance(headers, dict):
                        host_val = headers.pop("Host", None) or headers.pop("host", None)
                        if host_val and not ws.get("host"):
                            ws["host"] = host_val
                        if not headers:
                            ws.pop("headers", None)
        return normalized

    def _vmess_to_json(self, link: str) -> Optional[dict]:
        import base64
        try:
            b64 = link[8:].split("#", 1)[0].strip()
            # padding
            b64 += "=" * (-len(b64) % 4)
            decoded = base64.urlsafe_b64decode(b64).decode("utf-8")
            vmess = json.loads(decoded)
            port = int(vmess.get("port", 443))
            tls = vmess.get("tls", "") == "tls"
            net = vmess.get("net", "tcp")
            ws_path = vmess.get("path", "/")
            host = vmess.get("host", vmess.get("add", ""))
            server_addr = vmess.get("add", "")

            stream_settings: dict = {"network": net}
            if net == "ws":
                ws_cfg: dict = {"path": ws_path or "/"}
                if host:
                    if uses_flat_outbound_settings():
                        ws_cfg["host"] = host
                    else:
                        ws_cfg["headers"] = {"Host": host}
                stream_settings["wsSettings"] = ws_cfg
            if tls:
                stream_settings["security"] = "tls"
                stream_settings["tlsSettings"] = {
                    "serverName": host or server_addr,
                    "fingerprint": "chrome"
                }

            return self._base_outbound_json(
                protocol="vmess",
                address=server_addr,
                port=port,
                users=[{
                    "id": vmess.get("id", ""),
                    "alterId": int(vmess.get("aid", 0)),
                    "security": vmess.get("scy", "auto"),
                }],
                stream_settings=stream_settings,
            )
        except Exception as e:
            logger.error(f"vmess parse error: {e}")
            return None

    def _vless_to_json(self, link: str) -> Optional[dict]:
        try:
            from urllib.parse import urlparse, parse_qs, unquote
            parsed = urlparse(link)
            uuid = parsed.username or ""
            address = parsed.hostname or ""
            port = parsed.port or 443
            params = parse_qs(parsed.query)
            net = params.get("type", ["tcp"])[0]
            security = params.get("security", ["none"])[0]
            sni = params.get("sni", [""])[0]
            path = unquote(params.get("path", ["/"])[0])
            host = params.get("host", [""])[0]
            flow = params.get("flow", [""])[0]
            fp = params.get("fp", ["chrome"])[0]
            encryption = params.get("encryption", ["none"])[0]
            alpn = params.get("alpn", [""])[0]

            stream_settings: dict = {"network": net}
            if net == "ws":
                ws_cfg: dict = {"path": path if path.startswith("/") else f"/{path}"}
                if host or sni:
                    if uses_flat_outbound_settings():
                        ws_cfg["host"] = host or sni
                    else:
                        ws_cfg["headers"] = {"Host": host or sni}
                stream_settings["wsSettings"] = ws_cfg
            elif net == "httpupgrade":
                hu_cfg: dict = {"path": path if path.startswith("/") else f"/{path}"}
                if host or sni:
                    hu_cfg["host"] = host or sni
                stream_settings["httpupgradeSettings"] = hu_cfg
            elif net == "grpc":
                stream_settings["grpcSettings"] = {
                    "serviceName": params.get("serviceName", [""])[0]
                }
            elif net in ("xhttp", "splithttp"):
                stream_settings["xhttpSettings"] = {
                    "path": path if path.startswith("/") else f"/{path}",
                    "host": host or sni or address
                }

            if security == "tls":
                stream_settings["security"] = "tls"
                server_name = sni or host or address
                tls_settings: dict = {
                    "serverName": server_name,
                    "fingerprint": fp or "chrome"
                }
                if alpn:
                    tls_settings["alpn"] = [a.strip() for a in alpn.split(",") if a.strip()]
                stream_settings["tlsSettings"] = tls_settings
            elif security == "reality":
                stream_settings["security"] = "reality"
                stream_settings["realitySettings"] = {
                    "serverName": sni or host or address,
                    "fingerprint": fp or "chrome",
                    "publicKey": params.get("pbk", [""])[0],
                    "shortId": params.get("sid", [""])[0],
                    "spiderX": params.get("spx", ["/"])[0],
                }

            user: dict = {
                "id": uuid,
                "encryption": encryption if encryption else "none"
            }
            if flow:
                user["flow"] = flow

            return self._base_outbound_json(
                protocol="vless",
                address=address,
                port=port,
                users=[user],
                stream_settings=stream_settings,
            )
        except Exception as e:
            logger.error(f"vless parse error: {e}")
            return None

    def _trojan_to_json(self, link: str) -> Optional[dict]:
        try:
            from urllib.parse import urlparse, parse_qs
            parsed = urlparse(link)
            password = parsed.username or ""
            address = parsed.hostname or ""
            port = parsed.port or 443
            params = parse_qs(parsed.query)
            sni = params.get("sni", [address])[0]
            net = params.get("type", ["tcp"])[0]
            path = params.get("path", ["/"])[0]
            host = params.get("host", [address])[0]

            stream_settings: dict = {
                "network": net,
                "security": "tls",
                "tlsSettings": {
                    "serverName": sni or host or address,
                    "fingerprint": "chrome"
                },
            }
            if net == "ws":
                ws_cfg: dict = {"path": path}
                ws_host = host or sni or address
                if ws_host:
                    if uses_flat_outbound_settings():
                        ws_cfg["host"] = ws_host
                    else:
                        ws_cfg["headers"] = {"Host": ws_host}
                stream_settings["wsSettings"] = ws_cfg

            return self._base_outbound_json(
                protocol="trojan",
                address=address,
                port=port,
                users=[{"password": password}],
                stream_settings=stream_settings,
            )
        except Exception as e:
            logger.error(f"trojan parse error: {e}")
            return None

    def _ss_to_json(self, link: str) -> Optional[dict]:
        import base64
        from urllib.parse import urlparse, unquote
        try:
            if "#" in link:
                link = link.split("#", 1)[0]
            link = link.strip()

            # Legacy full-base64 format: ss://BASE64(method:password@host:port)
            body = link[5:]
            if "@" not in body:
                b64_part = body.split("?", 1)[0]
                b64_part += "=" * (-len(b64_part) % 4)
                try:
                    decoded_full = base64.urlsafe_b64decode(b64_part).decode("utf-8")
                    if "@" in decoded_full:
                        query_part = f"?{body.split('?', 1)[1]}" if "?" in body else ""
                        link = f"ss://{decoded_full}{query_part}"
                except Exception:
                    pass

            parsed = urlparse(link)
            address = parsed.hostname or ""
            port = parsed.port or 443
            userinfo = unquote(parsed.username or "")
            password_from_parsed = unquote(parsed.password or "")

            method = ""
            password = ""

            if userinfo:
                if password_from_parsed:
                    method = userinfo
                    password = password_from_parsed
                else:
                    try:
                        b64 = userinfo + "=" * (-len(userinfo) % 4)
                        decoded = base64.urlsafe_b64decode(b64).decode("utf-8")
                        if ":" in decoded:
                            parts = decoded.split(":", 1)
                            method = parts[0]
                            password = parts[1]
                    except Exception:
                        pass

                    if not method or not password:
                        if ":" in userinfo:
                            parts = userinfo.split(":", 1)
                            method = parts[0]
                            password = parts[1]
                        else:
                            method = "chacha20-ietf-poly1305"
                            password = userinfo

            if not address or not password:
                return None

            if not method:
                method = "chacha20-ietf-poly1305"

            server_item = {
                "address": address,
                "port": port,
                "method": method,
                "password": password
            }

            outbound_settings: dict = (
                server_item
                if uses_flat_outbound_settings()
                else {"servers": [server_item]}
            )

            return {
                "log": {"loglevel": "warning"},
                "inbounds": [
                    {
                        "port": 1080,
                        "listen": "127.0.0.1",
                        "protocol": "socks",
                        "settings": {
                            "auth": "noauth",
                            "udp": True,
                        },
                        "tag": "socks-in-1080"
                    },
                    {
                        "port": 10808,
                        "listen": "127.0.0.1",
                        "protocol": "socks",
                        "settings": {
                            "auth": "noauth",
                            "udp": True,
                        },
                        "tag": "socks-in-10808"
                    },
                    {
                        "port": 10809,
                        "listen": "127.0.0.1",
                        "protocol": "http",
                        "settings": {},
                        "tag": "http-in-10809"
                    },
                    {
                        "port": 1081,
                        "listen": "127.0.0.1",
                        "protocol": "http",
                        "settings": {},
                        "tag": "http-in-1081"
                    }
                ],
                "outbounds": [
                    {
                        "protocol": "shadowsocks",
                        "tag": "proxy",
                        "settings": outbound_settings,
                    },
                    {"protocol": "freedom", "tag": "direct"}
                ],
                "routing": {
                    "domainStrategy": "IPIfNonMatch",
                    "rules": [
                        {
                            "type": "field",
                            "ip": [
                                "127.0.0.0/8",
                                "10.0.0.0/8",
                                "172.16.0.0/12",
                                "192.168.0.0/16",
                            ],
                            "outboundTag": "direct"
                        }
                    ]
                }
            }
        except Exception as e:
            logger.error(f"ss parse error: {e}")
            return None

    def _base_outbound_json(
        self,
        protocol: str,
        address: str,
        port: int,
        users: list,
        stream_settings: dict,
    ) -> dict:
        """ساخت JSON کامل v2ray/xray با SOCKS5 inbound روی localhost:10808 و localhost:1080"""
        if uses_flat_outbound_settings():
            outbound_settings: dict = {
                "address": address,
                "port": port,
            }
            if protocol in ("vmess", "vless"):
                if users and isinstance(users, list) and isinstance(users[0], dict):
                    for k, v in users[0].items():
                        outbound_settings[k] = v
            elif protocol == "trojan":
                if users and isinstance(users, list) and len(users) > 0:
                    outbound_settings["password"] = users[0].get("password", "")
                else:
                    outbound_settings["password"] = ""
        else:
            server_item: dict = {
                "address": address,
                "port": port,
            }
            if protocol in ("vmess", "vless"):
                server_item["users"] = users
            elif protocol == "trojan":
                if users and isinstance(users, list) and len(users) > 0:
                    server_item["password"] = users[0].get("password", "")
                else:
                    server_item["password"] = ""
            outbound_settings = {
                "vnext" if protocol in ("vmess", "vless") else "servers": [server_item]
            }

        return {
            "log": {"loglevel": "warning"},
            "inbounds": [
                {
                    "port": 1080,
                    "listen": "127.0.0.1",
                    "protocol": "socks",
                    "settings": {
                        "auth": "noauth",
                        "udp": True,
                    },
                    "tag": "socks-in-1080"
                },
                {
                    "port": 10808,
                    "listen": "127.0.0.1",
                    "protocol": "socks",
                    "settings": {
                        "auth": "noauth",
                        "udp": True,
                    },
                    "tag": "socks-in-10808"
                },
                {
                    "port": 10809,
                    "listen": "127.0.0.1",
                    "protocol": "http",
                    "settings": {},
                    "tag": "http-in-10809"
                },
                {
                    "port": 1081,
                    "listen": "127.0.0.1",
                    "protocol": "http",
                    "settings": {},
                    "tag": "http-in-1081"
                }
            ],
            "outbounds": [
                {
                    "protocol": protocol,
                    "tag": "proxy",
                    "settings": outbound_settings,
                    "streamSettings": stream_settings,
                },
                {"protocol": "freedom", "tag": "direct"},
            ],
            "routing": {
                "domainStrategy": "IPIfNonMatch",
                "rules": [
                    {
                        "type": "field",
                        "ip": [
                            "127.0.0.0/8",
                            "10.0.0.0/8",
                            "172.16.0.0/12",
                            "192.168.0.0/16",
                        ],
                        "outboundTag": "direct"
                    }
                ]
            },
        }


# نمونه global
vpn_manager = VPNManager()
