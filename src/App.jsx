import { useEffect, useState } from "react";
import { riderApi } from "./services/api";

const formatDateTime = (value) => {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState(null);
  const [orders, setOrders] = useState([]);
  const [deliveryForms, setDeliveryForms] = useState({});
  const [collectionSummary, setCollectionSummary] = useState([]);
  const [qrLoadingByOrder, setQrLoadingByOrder] = useState({});

  const load = async () => {
    setLoading(true);
    try {
      const [me, orderRows, stats] = await Promise.all([
        riderApi("/auth/me"),
        riderApi("/orders"),
        riderApi("/orders/analytics/rider-collections")
      ]);
      setProfile(me.user);
      setOrders(orderRows || []);
      setCollectionSummary(stats.summary || []);
    } catch (err) {
      setStatusMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("gcc_rider_token");
    if (!token) return;
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    load();
  }, [ready]);

  const login = async (e) => {
    e.preventDefault();
    setStatusMsg("");
    try {
      const data = await riderApi("/auth/rider/login", {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      localStorage.setItem("gcc_rider_token", data.token);
      setUsername("");
      setPassword("");
      setReady(true);
    } catch (err) {
      setStatusMsg(err.message);
    }
  };

  const logout = () => {
    localStorage.removeItem("gcc_rider_token");
    setReady(false);
    setProfile(null);
    setOrders([]);
  };

  const updateDeliveryForm = (orderId, patch) => {
    setDeliveryForms((prev) => ({
      ...prev,
      [orderId]: {
        otp: "",
        collectionMode: "cash",
        ...(prev[orderId] || {}),
        ...patch
      }
    }));
  };

  const confirmDelivery = async (order) => {
    const form = deliveryForms[order._id] || { otp: "", collectionMode: "cash" };
    try {
      if (!/^\d{4}$/.test(String(form.otp || "").trim())) {
        throw new Error("Please enter 4-digit OTP");
      }
      if (String(order.paymentMethod || "cod").toLowerCase() === "cod" && !["cash", "online"].includes(form.collectionMode)) {
        throw new Error("Please choose cash or online collection mode");
      }
      const isCod = String(order.paymentMethod || "cod").toLowerCase() === "cod";
      const isUnpaidCod = isCod && String(order.paymentStatus || "pending").toLowerCase() !== "paid";
      if (isUnpaidCod && form.collectionMode === "online") {
        throw new Error("Online collection ke liye pehle QR generate karke payment complete karna hoga");
      }
      await riderApi(`/orders/${order._id}/confirm-delivery`, {
        method: "POST",
        body: JSON.stringify({
          otp: String(form.otp || "").trim(),
          collectionMode: form.collectionMode
        })
      });
      setStatusMsg("Order delivered successfully");
      updateDeliveryForm(order._id, { otp: "" });
      load();
    } catch (err) {
      setStatusMsg(err.message);
    }
  };

  const generateCodQr = async (order) => {
    try {
      setQrLoadingByOrder((prev) => ({ ...prev, [order._id]: true }));
      const data = await riderApi(`/orders/${order._id}/cod-payment-link`, { method: "POST" });
      updateDeliveryForm(order._id, {
        collectionMode: "online",
        paymentLink: data.paymentLink || null
      });
      setStatusMsg(data.message || "COD QR generated");
      load();
    } catch (err) {
      setStatusMsg(err.message);
    } finally {
      setQrLoadingByOrder((prev) => ({ ...prev, [order._id]: false }));
    }
  };

  if (!ready) {
    return (
      <main className="center">
        <form className="authCard" onSubmit={login}>
          <h1>Rider Login</h1>
          <p>Login with rider username/password assigned by store.</p>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" required />
          <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" type="password" required />
          <button type="submit">Login</button>
          {statusMsg ? <small className="error">{statusMsg}</small> : null}
        </form>
      </main>
    );
  }

  return (
    <main className="page">
      <header className="top">
        <div>
          <h1>Rider Dashboard</h1>
          <p>{profile?.name || profile?.username} | {profile?.store?.storeName || "Store"}</p>
        </div>
        <div className="row">
          <button type="button" className="ghost" onClick={load}>{loading ? "Refreshing..." : "Refresh"}</button>
          <button type="button" className="danger" onClick={logout}>Logout</button>
        </div>
      </header>

      {statusMsg ? <p className="status">{statusMsg}</p> : null}

      <section className="panel">
        <h3>Your Collection Summary</h3>
        <div className="orderGrid">
          {(collectionSummary.length ? collectionSummary : [{ rider: profile, totalAssignedOrders: 0, totalDeliveredOrders: 0, totalDeliveredAmount: 0, codCollectedAmount: 0 }]).map((entry, idx) => (
            <article className="card" key={entry.rider?._id || `self_${idx}`}>
              <p><strong>Rider:</strong> {entry.rider?.name || profile?.name || "You"}</p>
              <p><strong>Delivered:</strong> {entry.totalDeliveredOrders || 0} / {entry.totalAssignedOrders || 0}</p>
              <p><strong>Total Amount:</strong> Rs {Number(entry.totalDeliveredAmount || 0).toFixed(2)}</p>
              <p><strong>COD Collected:</strong> Rs {Number(entry.codCollectedAmount || 0).toFixed(2)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <h3>Assigned Orders</h3>
        <div className="orderGrid">
          {orders.map((order) => (
            <article className="card" key={order._id}>
              {(() => {
                const isCod = String(order.paymentMethod || "cod").toLowerCase() === "cod";
                const isPaid = String(order.paymentStatus || "pending").toLowerCase() === "paid";
                const isDelivered = String(order.status || "").toLowerCase() === "delivered";
                const form = deliveryForms[order._id] || { otp: "", collectionMode: "cash" };
                const paymentLink = form.paymentLink || {
                  id: order.codPaymentLinkId || "",
                  url: order.codPaymentLinkUrl || "",
                  qrImageUrl: order.codPaymentQrImageUrl || ""
                };

                return (
                  <>
              <p><strong>Order:</strong> #{order._id.slice(-6)} | Rs {order.total}</p>
              <p><strong>Placed:</strong> {formatDateTime(order.createdAt)}</p>
              <p><strong>Customer:</strong> {order.user?.name || "NA"}</p>
              <p><strong>Address:</strong> {order.address}</p>
              <p><strong>Payment:</strong> {String(order.paymentMethod || "cod").toUpperCase()} ({order.paymentStatus || "pending"})</p>
              <p><strong>Status:</strong> {order.status || "placed"}</p>
              <p><strong>Customer OTP:</strong> {order.deliveryOtp || "Waiting..."}</p>

              {!isDelivered ? (
                <>
                  {isCod ? (
                    <select
                      value={(form.collectionMode || "cash")}
                      onChange={(e) => updateDeliveryForm(order._id, { collectionMode: e.target.value })}
                    >
                      <option value="cash">Cash Collected</option>
                      <option value="online">Online Collected</option>
                    </select>
                  ) : null}

                  {isCod && !isPaid && form.collectionMode === "online" ? (
                    <div className="codQrBox">
                      <button
                        type="button"
                        onClick={() => generateCodQr(order)}
                        disabled={Boolean(qrLoadingByOrder[order._id])}
                      >
                        {qrLoadingByOrder[order._id] ? "Generating QR..." : "Generate COD QR"}
                      </button>
                      {paymentLink.url ? <a href={paymentLink.url} target="_blank" rel="noreferrer">Open Payment Link</a> : null}
                      {paymentLink.qrImageUrl ? <img src={paymentLink.qrImageUrl} alt="COD QR" className="qr" /> : null}
                      <small>Payment success hote hi order auto paid + delivered ho jayega.</small>
                    </div>
                  ) : (
                    <>
                      <input
                        placeholder="Enter 4-digit OTP"
                        value={form.otp || ""}
                        maxLength={4}
                        onChange={(e) => updateDeliveryForm(order._id, { otp: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                      />
                      <button type="button" onClick={() => confirmDelivery(order)}>
                        {isCod && form.collectionMode === "cash" && !isPaid ? "Confirm Cash + OTP" : "Confirm Delivery with OTP"}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <p><strong>Delivered At:</strong> {formatDateTime(order.deliveredAt || order.updatedAt)}</p>
              )}
                  </>
                );
              })()}
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
