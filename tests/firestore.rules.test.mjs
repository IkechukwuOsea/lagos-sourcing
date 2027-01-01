import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch
} from "firebase/firestore";

const projectId = "demo-lagos-sourcing";
const rules = readFileSync(new URL("../docs/proposed-firestore.rules", import.meta.url), "utf8");
let testEnv;

const profiles = {
  client: { fullName: "Test Client", role: "client", verified: false, createdAt: "test" },
  vendor: {
    fullName: "Test Vendor",
    phone: "08000000000",
    role: "vendor",
    businessName: "Test Supplies",
    market: "Test Market",
    categories: ["general"],
    verified: true,
    createdAt: "test"
  },
  unverified: { fullName: "Unverified Vendor", role: "vendor", verified: false, createdAt: "test" },
  otherVendor: { fullName: "Other Vendor", role: "vendor", verified: true, createdAt: "test" },
  admin: { fullName: "Test Admin", role: "admin", verified: false, createdAt: "test" }
};

async function seed(path, data) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), data);
  });
}

async function seedBaseOrder(id = "order-1", status = "requested", vendorId = "vendor") {
  await seed(`users/${vendorId}`, profiles[vendorId] ?? profiles.vendor);
  await seed("users/client", profiles.client);
  await seed(`orders/${id}`, {
    clientId: "client",
    clientName: "Test Client",
    vendorId,
    itemDesc: "Test item",
    status,
    autoReleased: false,
    createdAt: "test",
    updatedAt: "test"
  });
}

async function historyBatch(db, orderId, status, actorId) {
  const batch = writeBatch(db);
  batch.set(doc(db, "orderHistory", `history-${orderId}-${status}`), {
    orderId, status, actorId, createdAt: "test"
  });
  return batch;
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules }
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

after(async () => {
  await testEnv.cleanup();
});

describe("proposed Firestore Rules — emulator validation", () => {
  it("allows a client to create an order for a currently verified vendor with matching history atomically", async () => {
    await seed("users/client", profiles.client);
    await seed("users/vendor", profiles.vendor);
    const db = testEnv.authenticatedContext("client").firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "orders/order-new"), {
      clientId: "client",
      clientName: "Test Client",
      vendorId: "vendor",
      itemDesc: "Test item",
      status: "requested",
      autoReleased: false,
      createdAt: "test"
    });
    batch.set(doc(db, "orderHistory/history-new"), {
      orderId: "order-new", status: "requested", actorId: "client", createdAt: "test"
    });
    await assertSucceeds(batch.commit());
  });

  it("denies a client creating an order for an unverified vendor", async () => {
    await seed("users/client", profiles.client);
    await seed("users/unverified", profiles.unverified);
    const db = testEnv.authenticatedContext("client").firestore();
    await assertFails(setDoc(doc(db, "orders/order-bad"), {
      clientId: "client", clientName: "Test Client", vendorId: "unverified",
      itemDesc: "Test item", status: "requested", autoReleased: false, createdAt: "test"
    }));
  });

  it("allows a verified vendor to invoice an owned request with matching history atomically", async () => {
    await seedBaseOrder();
    const db = testEnv.authenticatedContext("vendor").firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, "orders/order-1"), {
      status: "invoiced", itemCost: 100, deliveryCost: 20, totalCost: 120,
      invoiceNumber: "INV-1", invoicedAt: "test", updatedAt: "test"
    });
    batch.set(doc(db, "orderHistory/history-invoiced"), {
      orderId: "order-1", status: "invoiced", actorId: "vendor", createdAt: "test"
    });
    await assertSucceeds(batch.commit());
  });

  it("denies vendor workflow transitions after a previously verified vendor is de-verified", async () => {
    await seedBaseOrder("order-1", "requested", "vendor");
    await seed("users/admin", profiles.admin);

    // Simulate the authorized admin de-verification action after the order exists.
    const adminDb = testEnv.authenticatedContext("admin").firestore();
    await assertSucceeds(updateDoc(doc(adminDb, "users/vendor"), {
      verified: false, updatedAt: "test"
    }));

    const vendorDb = testEnv.authenticatedContext("vendor").firestore();
    const batch = writeBatch(vendorDb);
    batch.update(doc(vendorDb, "orders/order-1"), {
      status: "invoiced", itemCost: 100, deliveryCost: 20, totalCost: 120,
      invoiceNumber: "INV-1", invoicedAt: "test", updatedAt: "test"
    });
    batch.set(doc(vendorDb, "orderHistory/history-deverified"), {
      orderId: "order-1", status: "invoiced", actorId: "vendor", createdAt: "test"
    });
    await assertFails(batch.commit());
  });

  it("allows client funding while the vendor remains verified", async () => {
    await seedBaseOrder("order-1", "invoiced");
    const db = testEnv.authenticatedContext("client").firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, "orders/order-1"), {
      status: "escrow_funded", escrowFundedAt: "test", updatedAt: "test"
    });
    batch.set(doc(db, "orderHistory/history-funded"), {
      orderId: "order-1", status: "escrow_funded", actorId: "client", createdAt: "test"
    });
    await assertSucceeds(batch.commit());
  });

  it("denies client funding after the vendor is de-verified", async () => {
    await seedBaseOrder("order-1", "invoiced", "unverified");
    const db = testEnv.authenticatedContext("client").firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, "orders/order-1"), {
      status: "escrow_funded", escrowFundedAt: "test", updatedAt: "test"
    });
    batch.set(doc(db, "orderHistory/history-funded-denied"), {
      orderId: "order-1", status: "escrow_funded", actorId: "client", createdAt: "test"
    });
    await assertFails(batch.commit());
  });

  it("allows a verified vendor to ship an owned funded order and create shipment in one batch", async () => {
    await seedBaseOrder("order-1", "escrow_funded");
    const db = testEnv.authenticatedContext("vendor").firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, "orders/order-1"), {
      status: "shipped", shipmentProof: "proof-reference", shippedAt: "test", updatedAt: "test"
    });
    batch.set(doc(db, "shipments/order-1"), {
      orderId: "order-1", vendorId: "vendor", carrier: "Test Carrier",
      trackingNumber: "TRACK-1", createdAt: "test"
    });
    batch.set(doc(db, "orderHistory/history-shipped"), {
      orderId: "order-1", status: "shipped", actorId: "vendor", createdAt: "test"
    });
    await assertSucceeds(batch.commit());
  });

  it("denies a vendor from updating shipment data for another vendor's order", async () => {
    await seedBaseOrder("order-1", "shipped", "otherVendor");
    await seed("shipments/order-1", {
      orderId: "order-1", vendorId: "otherVendor", carrier: "Old Carrier"
    });
    const db = testEnv.authenticatedContext("vendor").firestore();
    await assertFails(updateDoc(doc(db, "shipments/order-1"), { carrier: "Changed Carrier" }));
  });

  it("denies fabricated history that does not match the resulting order status", async () => {
    await seedBaseOrder("order-1", "requested");
    const db = testEnv.authenticatedContext("vendor").firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, "orders/order-1"), {
      status: "invoiced", itemCost: 100, deliveryCost: 20, totalCost: 120,
      invoiceNumber: "INV-1", invoicedAt: "test", updatedAt: "test"
    });
    batch.set(doc(db, "orderHistory/history-wrong"), {
      orderId: "order-1", status: "declined", actorId: "vendor", createdAt: "test"
    });
    await assertFails(batch.commit());
  });

  it("denies history creation when the order status did not change", async () => {
    await seedBaseOrder("order-1", "requested");
    const db = testEnv.authenticatedContext("client").firestore();
    await assertFails(setDoc(doc(db, "orderHistory/history-fabricated"), {
      orderId: "order-1", status: "requested", actorId: "client", createdAt: "test"
    }));
  });



  it("allows the owning verified vendor to update tracking details while the order is shipped", async () => {
    await seedBaseOrder("order-1", "shipped");
    await seed("shipments/order-1", {
      orderId: "order-1", vendorId: "vendor", carrier: "Old Carrier", trackingNumber: "OLD"
    });
    const db = testEnv.authenticatedContext("vendor").firestore();
    await assertSucceeds(updateDoc(doc(db, "shipments/order-1"), {
      carrier: "New Carrier", trackingNumber: "NEW"
    }));
  });

  it("denies the owning vendor from updating shipment details after the order is completed", async () => {
    await seedBaseOrder("order-1", "completed");
    await seed("shipments/order-1", {
      orderId: "order-1", vendorId: "vendor", carrier: "Old Carrier", trackingNumber: "OLD"
    });
    const db = testEnv.authenticatedContext("vendor").firestore();
    await assertFails(updateDoc(doc(db, "shipments/order-1"), {
      carrier: "Changed Carrier"
    }));
  });

  it("denies a client from reading an unrelated order", async () => {
    await seed("users/client", profiles.client);
    await seed("users/otherClient", { ...profiles.client, fullName: "Other Client" });
    await seed("users/vendor", profiles.vendor);
    await seed("orders/private-order", {
      clientId: "otherClient", vendorId: "vendor", itemDesc: "Private item",
      status: "requested", createdAt: "test"
    });
    const db = testEnv.authenticatedContext("client").firestore();
    await assertFails(getDoc(doc(db, "orders/private-order")));
  });

  it("documents the unresolved vendor phone exposure: clients can read the verified vendor profile document", async () => {
    await seed("users/client", profiles.client);
    await seed("users/vendor", profiles.vendor);
    const db = testEnv.authenticatedContext("client").firestore();
    const snap = await assertSucceeds(getDoc(doc(db, "users/vendor")));
    assert.equal(snap.data().phone, "08000000000");
  });

  it("documents the unresolved adminNotes exposure: participants can read notes stored on the dispute document", async () => {
    await seedBaseOrder("order-1", "disputed");
    await seed("disputes/order-1", {
      orderId: "order-1", raisedBy: "client", reason: "Test dispute",
      status: "resolved", resolution: "refund", adminNotes: "Internal review note"
    });
    const db = testEnv.authenticatedContext("client").firestore();
    const snap = await assertSucceeds(getDoc(doc(db, "disputes/order-1")));
    assert.equal(snap.data().adminNotes, "Internal review note");
  });
});
