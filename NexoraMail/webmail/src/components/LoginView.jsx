import React, { useState } from "react";
import { Lock, User, ArrowRight, AlertCircle } from "lucide-react";
import { api } from "../api/client";
import NexoraLogo from "./NexoraLogo";

export default function LoginView({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api.login(username.trim(), password);
      onLogin(res.user);
    } catch (err) {
      setError(err.message || "登录失败，请检查账号和密码");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F0F4F9] flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] bg-white rounded-3xl shadow-sm border border-[#E1E5EA] p-8 sm:p-10">
        <div className="flex flex-col items-center text-center mb-8">
          <h1><NexoraLogo className="text-2xl" /></h1>
          <p className="text-sm text-[#5F6368] mt-1">登录你的 Nexora 邮箱账户</p>
        </div>

        {error && (
          <div className="mb-5 flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5F6368] mb-1.5 ml-1">
              用户名或邮箱地址
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="例如 himpq 或 himpq@himpqblog.cn"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#C4C7C5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5F6368] mb-1.5 ml-1">
              密码
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入邮箱密码"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#C4C7C5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#25636EB] focus:ring-2 focus:ring-[#2563EB]/15 transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 flex items-center justify-center gap-2 bg-[#2E5BFF] hover:bg-[#1E4AD9] disabled:opacity-60 text-white font-medium text-sm py-2.5 px-4 rounded-full transition shadow-sm"
          >
            <span>{loading ? "正在登录..." : "登录邮箱"}</span>
            {!loading && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
