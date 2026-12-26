import SwiftUI

@main
struct ZServerProApp: App {
    @StateObject private var engine = ZServerEngine.shared

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 12/255, green: 16/255, blue: 24/255)
                    .ignoresSafeArea()
                if engine.isReady {
                    WebViewContainer(url: URL(string: "http://127.0.0.1:\(engine.controlPort)/")!)
                        .ignoresSafeArea(edges: .bottom)
                } else {
                    VStack(spacing: 14) {
                        ProgressView()
                            .tint(Color(red: 16/255, green: 185/255, blue: 129/255))
                        Text("Đang khởi động Z-Server Pro…")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.white.opacity(0.85))
                    }
                }
            }
            .preferredColorScheme(.dark)
            .onAppear {
                engine.start()
            }
        }
    }
}
